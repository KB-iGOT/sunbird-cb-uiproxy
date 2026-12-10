jest.mock('../../../src/configs/samlSpProviders.config', () => ({
  buildIgotSpLink: jest.fn(),
  buildIgotSpRedirectUri: jest.fn(),
}))

import express from 'express'
import expressSession from 'express-session'
import supertest from 'supertest'
import { buildIgotSpLink, buildIgotSpRedirectUri } from '../../../src/configs/samlSpProviders.config'
import { samlDeeplink } from '../../../src/publicApi_v8/samlDeeplink'
import { CONSTANTS } from '../../../src/utils/env'
import * as logger from '../../../src/utils/logger'

const mockedBuild = buildIgotSpLink as jest.Mock
const mockedRedirectUri = buildIgotSpRedirectUri as jest.Mock

const CALLBACK = 'https://portal.example.com/protected/v8/resource/?auth_callback=1'

/** No session middleware: the handler must still redirect. */
function buildApp() {
  const app = express()
  app.use('/public/v8/saml', samlDeeplink)
  return app
}

/**
 * With express-session, plus test-only routes to seed and read the session so the
 * deeplink's write to auth_redirect_uri can be observed through the session cookie.
 */
function buildAppWithSession(store: expressSession.Store = new expressSession.MemoryStore()) {
  const app = express()
  app.use(expressSession({ resave: false, saveUninitialized: false, secret: 'test-secret', store }))
  app.get('/test/seed', (req, res) => {
    // tslint:disable-next-line: no-any
    (req.session as any).auth_redirect_uri = req.query.value
    res.sendStatus(204)
  })
  app.get('/test/session', (req, res) => {
    // tslint:disable-next-line: no-any
    res.json({ authRedirectUri: (req.session as any).auth_redirect_uri || null })
  })
  app.use('/public/v8/saml', samlDeeplink)
  return app
}

describe('samlDeeplink', () => {
  beforeEach(() => {
    mockedRedirectUri.mockReturnValue(CALLBACK)
  })

  afterEach(() => {
    // tslint:disable-next-line: no-any
    (CONSTANTS as any).SAML_SP_DEFAULT_IDP = 'sbi'
    jest.restoreAllMocks()
  })

  it('redirects to the built SAML login url using the default IdP when none is given', async () => {
    mockedBuild.mockReturnValue('https://kc.example.com/auth?state=1')
    const res = await supertest(buildApp()).get('/public/v8/saml/deeplink')
    expect(res.status).toBe(302)
    expect(res.header.location).toBe('https://kc.example.com/auth?state=1')
    expect(mockedBuild).toHaveBeenCalledWith(CONSTANTS.SAML_SP_DEFAULT_IDP, expect.any(String), expect.any(String), undefined)
  })

  it('uses the idp query param over the default when provided', async () => {
    mockedBuild.mockReturnValue('https://kc.example.com/auth?state=2')
    await supertest(buildApp()).get('/public/v8/saml/deeplink?idp=other-idp')
    expect(mockedBuild).toHaveBeenCalledWith('other-idp', expect.any(String), expect.any(String), undefined)
  })

  it('returns 400 when there is no idp available at all', async () => {
    // tslint:disable-next-line: no-any
    (CONSTANTS as any).SAML_SP_DEFAULT_IDP = ''
    const res = await supertest(buildApp()).get('/public/v8/saml/deeplink')
    expect(res.status).toBe(400)
    expect(mockedBuild).not.toHaveBeenCalled()
  })

  it('returns 500 when building the deeplink throws', async () => {
    mockedBuild.mockImplementation(() => {
      throw new Error('boom')
    })
    const res = await supertest(buildApp()).get('/public/v8/saml/deeplink')
    expect(res.status).toBe(500)
  })

  describe('mybharat course deeplink', () => {
    const TOC = CONSTANTS.MYBHARAT_PORTAL_HOST + CONSTANTS.MYBHARAT_TOC_PATH

    it('sends the user to the Keycloak SAML login, not straight to the course TOC', async () => {
      mockedBuild.mockReturnValue('https://kc.example.com/auth?state=3')
      const res = await supertest(buildApp())
        .get('/public/v8/saml/deeplink?idp=mybharat&courseId=do_114590707743064064129')
      expect(res.status).toBe(302)
      expect(res.header.location).toBe('https://kc.example.com/auth?state=3')
      expect(res.header.location).not.toBe(TOC + 'do_114590707743064064129')
    })

    it('passes the course TOC url as the post-login redirect', async () => {
      mockedBuild.mockReturnValue('https://kc.example.com/auth?state=3')
      await supertest(buildApp())
        .get('/public/v8/saml/deeplink?idp=mybharat&courseId=do_114590707743064064129')
      expect(mockedBuild).toHaveBeenCalledWith(
        'mybharat', expect.any(String), expect.any(String), TOC + 'do_114590707743064064129')
    })

    it('matches the mybharat idp case-insensitively', async () => {
      mockedBuild.mockReturnValue('https://kc.example.com/auth')
      await supertest(buildApp()).get('/public/v8/saml/deeplink?idp=MyBharat&courseId=do_1')
      expect(mockedBuild).toHaveBeenCalledWith('MyBharat', expect.any(String), expect.any(String), TOC + 'do_1')
    })

    it('uses the normal login flow when mybharat has no courseId', async () => {
      mockedBuild.mockReturnValue('https://kc.example.com/auth')
      const res = await supertest(buildApp()).get('/public/v8/saml/deeplink?idp=mybharat')
      expect(res.status).toBe(302)
      expect(mockedBuild).toHaveBeenCalledWith('mybharat', expect.any(String), expect.any(String), undefined)
    })

    it('ignores courseId for other idps', async () => {
      mockedBuild.mockReturnValue('https://kc.example.com/auth')
      await supertest(buildApp()).get('/public/v8/saml/deeplink?idp=sbi&courseId=do_1')
      expect(mockedBuild).toHaveBeenCalledWith('sbi', expect.any(String), expect.any(String), undefined)
    })

    it.each([
      'https://evil.example.com',
      'do_1/../../x',
      'do_1?x=1',
      'abc',
      'do_',
    ])('returns 400 for an invalid courseId %p', async (courseId) => {
      const res = await supertest(buildApp())
        .get('/public/v8/saml/deeplink').query({ courseId, idp: 'mybharat' })
      expect(res.status).toBe(400)
      expect(mockedBuild).not.toHaveBeenCalled()
      expect(mockedRedirectUri).not.toHaveBeenCalled()
    })

    it('returns 400 when courseId is repeated', async () => {
      const res = await supertest(buildApp())
        .get('/public/v8/saml/deeplink?idp=mybharat&courseId=do_1&courseId=do_2')
      expect(res.status).toBe(400)
    })
  })

  // keycloak-connect's postAuth sends session.auth_redirect_uri as redirect_uri in the
  // code-to-token call; Keycloak rejects the code with invalid_code unless it matches the
  // redirect_uri of the auth request. These cover the deeplink keeping the two in step.
  describe('session auth_redirect_uri for the code exchange', () => {
    it('builds the session redirect_uri from the same host and post-login redirect as the login url', async () => {
      mockedBuild.mockReturnValue('https://kc.example.com/auth')
      await supertest(buildAppWithSession())
        .get('/public/v8/saml/deeplink?idp=mybharat&courseId=do_1')
        .set('Host', 'mybharat-portal.example.com')
      const toc = CONSTANTS.MYBHARAT_PORTAL_HOST + CONSTANTS.MYBHARAT_TOC_PATH + 'do_1'
      expect(mockedBuild).toHaveBeenCalledWith('mybharat', 'mybharat-portal.example.com', expect.any(String), toc)
      expect(mockedRedirectUri).toHaveBeenCalledWith('mybharat-portal.example.com', toc)
    })

    it('builds the session redirect_uri without a post-login redirect for a plain deeplink', async () => {
      mockedBuild.mockReturnValue('https://kc.example.com/auth')
      await supertest(buildAppWithSession())
        .get('/public/v8/saml/deeplink?idp=sbi')
        .set('Host', 'portal.example.com')
      expect(mockedRedirectUri).toHaveBeenCalledWith('portal.example.com', undefined)
    })

    it('stores the callback in the session and still redirects to Keycloak', async () => {
      mockedBuild.mockReturnValue('https://kc.example.com/auth?state=9')
      const agent = supertest.agent(buildAppWithSession())

      const res = await agent.get('/public/v8/saml/deeplink?idp=mybharat&courseId=do_1')
      expect(res.status).toBe(302)
      expect(res.header.location).toBe('https://kc.example.com/auth?state=9')
      expect(res.header['set-cookie']).toEqual(expect.arrayContaining([expect.stringMatching(/^connect\.sid=/)]))

      const session = await agent.get('/test/session')
      expect(session.body).toEqual({ authRedirectUri: CALLBACK })
    })

    it('overwrites a stale auth_redirect_uri left by an earlier login', async () => {
      mockedBuild.mockReturnValue('https://kc.example.com/auth')
      const agent = supertest.agent(buildAppWithSession())
      await agent.get('/test/seed').query({ value: 'https://portal.example.com/page/old?auth_callback=1' })

      const infoSpy = jest.spyOn(logger, 'logInfo')
      await agent.get('/public/v8/saml/deeplink?idp=sbi')

      const session = await agent.get('/test/session')
      expect(session.body).toEqual({ authRedirectUri: CALLBACK })
      expect(infoSpy).toHaveBeenCalledWith(expect.stringContaining(
        'previous=https://portal.example.com/page/old?auth_callback=1'))
    })

    it('logs and still redirects when the session cannot be saved', async () => {
      mockedBuild.mockReturnValue('https://kc.example.com/auth')
      const store = new expressSession.MemoryStore()
      store.set = (_sid, _session, callback) => {
        if (callback) {
          callback(new Error('store down'))
        }
      }
      const errorSpy = jest.spyOn(logger, 'logError')

      const res = await supertest(buildAppWithSession(store)).get('/public/v8/saml/deeplink?idp=sbi')
      expect(res.status).toBe(302)
      expect(res.header.location).toBe('https://kc.example.com/auth')
      expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining('failed to save session'))
    })

    it('logs an error and still redirects when there is no session middleware', async () => {
      mockedBuild.mockReturnValue('https://kc.example.com/auth')
      const errorSpy = jest.spyOn(logger, 'logError')

      const res = await supertest(buildApp()).get('/public/v8/saml/deeplink?idp=sbi')
      expect(res.status).toBe(302)
      expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining('no express session'))
    })
  })
})
