import { CONSTANTS } from '../../../src/utils/env'
import { buildIgotSpLink, buildIgotSpRedirectUri } from '../../../src/configs/samlSpProviders.config'

describe('buildIgotSpRedirectUri', () => {
  it('is the configured SAML callback on the given host', () => {
    expect(buildIgotSpRedirectUri('portal.example.com')).toBe(
      'https://portal.example.com' + CONSTANTS.SAML_SP_REDIRECT_PATH)
  })

  it('appends the post-login redirect as an encoded redirect_uri param', () => {
    const toc = 'https://mybharat-portal.example.com/app/toc/do_123'
    expect(buildIgotSpRedirectUri('portal.example.com', toc)).toBe(
      'https://portal.example.com' + CONSTANTS.SAML_SP_REDIRECT_PATH + '&redirect_uri=' + encodeURIComponent(toc))
  })

  // The deeplink stores this value as session.auth_redirect_uri, which keycloak-connect sends
  // as redirect_uri in the code exchange. Keycloak returns invalid_code unless it is exactly
  // the redirect_uri of the auth request, so the two must never drift apart.
  it.each([
    ['without a post-login redirect', undefined],
    ['with a post-login redirect', 'https://mybharat-portal.example.com/app/toc/do_114590707743064064129'],
  ])('equals the redirect_uri inside the login url %s', (_label, postLoginRedirect) => {
    const loginUrl = buildIgotSpLink('mybharat', 'mybharat-portal.example.com', 'state-1', postLoginRedirect)
    expect(new URL(loginUrl).searchParams.get('redirect_uri')).toBe(
      buildIgotSpRedirectUri('mybharat-portal.example.com', postLoginRedirect))
  })
})

describe('buildIgotSpLink', () => {
  it('builds a Keycloak authorization URL with the expected fixed params', () => {
    const url = buildIgotSpLink('sbi', 'portal.example.com', 'state-123')
    const parsed = new URL(url)

    expect(parsed.origin + parsed.pathname).toBe(
      `${CONSTANTS.PORTAL_AUTH_SERVER_URL}/realms/${CONSTANTS.KEYCLOAK_REALM}/protocol/openid-connect/auth`
    )
    expect(parsed.searchParams.get('client_id')).toBe('portal')
    expect(parsed.searchParams.get('state')).toBe('state-123')
    expect(parsed.searchParams.get('scope')).toBe('openid')
    expect(parsed.searchParams.get('response_type')).toBe('code')
  })

  it('builds the redirect_uri from the host and the configured SAML redirect path', () => {
    const url = buildIgotSpLink('sbi', 'portal.example.com', 'state-123')
    const parsed = new URL(url)
    expect(parsed.searchParams.get('redirect_uri')).toBe('https://portal.example.com' + CONSTANTS.SAML_SP_REDIRECT_PATH)
  })

  it('appends kc_idp_hint when an idpClient is given', () => {
    const url = buildIgotSpLink('sbi', 'portal.example.com', 'state-123')
    expect(new URL(url).searchParams.get('kc_idp_hint')).toBe('sbi')
  })

  it('omits kc_idp_hint when no idpClient is given', () => {
    const url = buildIgotSpLink('', 'portal.example.com', 'state-123')
    expect(new URL(url).searchParams.has('kc_idp_hint')).toBe(false)
  })

  it('adds the post-login redirect to the callback as its own redirect_uri param', () => {
    const toc = 'https://mybharat-portal.example.com/app/toc/do_123'
    const url = buildIgotSpLink('mybharat', 'portal.example.com', 'state-123', toc)
    const callback = new URL(new URL(url).searchParams.get('redirect_uri') as string)

    expect(callback.origin).toBe('https://portal.example.com')
    // The configured callback path and its params are kept...
    expect('https://portal.example.com' + CONSTANTS.SAML_SP_REDIRECT_PATH).toBe(
      callback.href.split(/[?&]redirect_uri=/)[0])
    // ...and the destination round-trips intact through both levels of encoding.
    expect(callback.searchParams.get('redirect_uri')).toBe(toc)
  })

  it('uses ? as the separator when the callback path has no query string', () => {
    // tslint:disable-next-line: no-any
    const constants = CONSTANTS as any
    const original = constants.SAML_SP_REDIRECT_PATH
    constants.SAML_SP_REDIRECT_PATH = '/protected/v8/resource/'
    try {
      const url = buildIgotSpLink('mybharat', 'portal.example.com', 's', 'https://x.example.com/app/toc/do_1')
      expect(new URL(url).searchParams.get('redirect_uri')).toBe(
        'https://portal.example.com/protected/v8/resource/?redirect_uri=' + encodeURIComponent('https://x.example.com/app/toc/do_1'))
    } finally {
      constants.SAML_SP_REDIRECT_PATH = original
    }
  })

  it('leaves the callback unchanged without a post-login redirect', () => {
    const url = buildIgotSpLink('sbi', 'portal.example.com', 'state-123')
    expect(new URL(url).searchParams.get('redirect_uri')).not.toContain('redirect_uri=')
  })
})
