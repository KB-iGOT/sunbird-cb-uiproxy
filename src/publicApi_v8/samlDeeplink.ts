import express from 'express'
import uuid from 'uuid'
import { buildIgotSpLink, buildIgotSpRedirectUri } from '../configs/samlSpProviders.config'
import { CONSTANTS } from '../utils/env'
import { logDebug, logError, logInfo } from '../utils/logger'

export const samlDeeplink = express.Router()

// Content ids look like do_114590707743064064129. Anything else is rejected so the
// value can't change the redirect target.
const COURSE_ID_REGEX = /^do_\w+$/

/** After-login destination for the given IdP, '' for the default (/page/home), or null if invalid. */
function getPostLoginRedirect(idpClient: string, courseId: unknown): string | null {
  if (idpClient.toLowerCase() !== CONSTANTS.MYBHARAT_IDP.toLowerCase() || courseId === undefined || courseId === '') {
    return ''
  }
  if (typeof courseId !== 'string' || !COURSE_ID_REGEX.test(courseId)) {
    return null
  }
  return CONSTANTS.MYBHARAT_PORTAL_HOST + CONSTANTS.MYBHARAT_TOC_PATH + courseId
}

/**
 * iGOT SAML SP deeplink.
 *   GET /public/v8/saml/deeplink            -> uses SAML_SP_DEFAULT_IDP (sbi)
 *   GET /public/v8/saml/deeplink?idp=sbi     -> explicit IdP client
 *   GET /public/v8/saml/deeplink?idp=mybharat&courseId=do_123
 *                                            -> after login, lands on MYBHARAT_PORTAL_HOST/app/toc/do_123
 */
samlDeeplink.get('/deeplink', (req, res) => {
  // tslint:disable-next-line: no-any
  const query = req.query as any
  const idpClient = String(query.idp || CONSTANTS.SAML_SP_DEFAULT_IDP || '')
  logInfo('saml-test /deeplink: entered host=' + (req.get('host') || req.hostname)
    + ' idp=' + idpClient)

  if (!idpClient) {
    logError('saml-test /deeplink: missing idpClient, returning 400')
    res.status(400).json({ error: 'Missing IdP client. Pass ?idp=<idp> or set SAML_SP_DEFAULT_IDP.' })
    return
  }
  const postLoginRedirect = getPostLoginRedirect(idpClient, query.courseId)
  if (postLoginRedirect === null) {
    logError('saml-test /deeplink: invalid courseId for idp=' + idpClient + ', returning 400')
    res.status(400).json({ error: 'Invalid courseId.' })
    return
  }
  try {
    const host = req.get('host') || req.hostname
    const state = uuid.v4()
    if (postLoginRedirect) {
      logInfo('saml-test /deeplink: post-login redirect for idp=' + idpClient + ' -> ' + postLoginRedirect)
    }
    const url = buildIgotSpLink(idpClient, host, state, postLoginRedirect || undefined)
    const authRedirectUri = buildIgotSpRedirectUri(host, postLoginRedirect || undefined)
    logDebug('iGOT SAML deeplink built for idp=' + idpClient + ' -> ' + url)

    if (!req.session) {
      // Without a session keycloak-connect has nothing to send as redirect_uri in the code
      // exchange, so Keycloak will reject the code with invalid_code.
      logError('saml-test /deeplink: no express session on request; code exchange will fail'
        + ' with invalid_code. idp=' + idpClient)
      res.redirect(url)
      return
    }

    // keycloak-connect's postAuth sends session.auth_redirect_uri as redirect_uri in the
    // code-to-token call. It must equal the redirect_uri in the auth request above, or Keycloak
    // rejects the code with invalid_code ("Incorrect redirect_uri"). protect()/forceLogin sets
    // this for normal logins; this deeplink builds the auth URL itself, so set it here.
    // tslint:disable-next-line: no-any
    const session = req.session as any
    const previousAuthRedirectUri = session.auth_redirect_uri
    session.auth_redirect_uri = authRedirectUri
    logInfo('saml-test /deeplink: set session auth_redirect_uri=' + authRedirectUri
      + ' (previous=' + previousAuthRedirectUri + ') sessionId=' + req.sessionID + ' idp=' + idpClient)

    req.session.save((saveErr) => {
      if (saveErr) {
        logError('saml-test /deeplink: failed to save session before Keycloak redirect, sessionId='
          + req.sessionID + ': ' + saveErr)
      } else {
        logInfo('saml-test /deeplink: session saved, redirecting to Keycloak login url for idp='
          + idpClient + ' sessionId=' + req.sessionID)
      }
      res.redirect(url)
    })
  } catch (err) {
    logError('saml-test /deeplink: failed to build deeplink for idp=' + idpClient + ': ' + err)
    res.status(500).json({ error: CONSTANTS.INTERNAL_SERVER_ERR_MSG })
  }
})
