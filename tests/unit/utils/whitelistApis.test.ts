import { API_LIST } from '../../../src/utils/whitelistApis'
import { ROLE } from '../../../src/utils/roles'

describe('whitelistApis API_LIST', () => {
  describe('contentpartner v2 create/update', () => {
    it('whitelists create with SPV_ADMIN role check', () => {
      const entry = API_LIST.URL['/proxies/v8/contentpartner/v2/create']
      expect(entry).toBeDefined()
      expect(entry.checksNeeded).toContain('ROLE_CHECK')
      expect(entry.ROLE_CHECK).toEqual([ROLE.SPV_ADMIN])
    })

    it('whitelists update with SPV_ADMIN role check', () => {
      const entry = API_LIST.URL['/proxies/v8/contentpartner/v2/update']
      expect(entry).toBeDefined()
      expect(entry.checksNeeded).toContain('ROLE_CHECK')
      expect(entry.ROLE_CHECK).toEqual([ROLE.SPV_ADMIN])
    })

    it('registers create and update as URL_PATTERN entries', () => {
      expect(API_LIST.URL_PATTERN).toContain('/proxies/v8/contentpartner/v2/create')
      expect(API_LIST.URL_PATTERN).toContain('/proxies/v8/contentpartner/v2/update')
    })
  })

  describe('ciosIntegration lti ssotest', () => {
    it('whitelists the parameterised route with SPV_ADMIN role check', () => {
      const entry = API_LIST.URL['/proxies/v8/ciosIntegration/lti/ssotest/:partnerCode']
      expect(entry).toBeDefined()
      expect(entry.checksNeeded).toContain('ROLE_CHECK')
      expect(entry.ROLE_CHECK).toEqual([ROLE.SPV_ADMIN])
    })

    it('registers the route as a URL_PATTERN entry', () => {
      expect(API_LIST.URL_PATTERN).toContain('/proxies/v8/ciosIntegration/lti/ssotest/:partnerCode')
    })
  })

  describe('cios-enroll lti redirect', () => {
    it('whitelists the parameterised route with PUBLIC role check', () => {
      const entry = API_LIST.URL['/proxies/v8/cios-enroll/lti/redirect/:providerId/:courseId']
      expect(entry).toBeDefined()
      expect(entry.checksNeeded).toContain('ROLE_CHECK')
      expect(entry.ROLE_CHECK).toEqual([ROLE.PUBLIC])
    })

    it('registers the route as a URL_PATTERN entry', () => {
      expect(API_LIST.URL_PATTERN).toContain('/proxies/v8/cios-enroll/lti/redirect/:providerId/:courseId')
    })
  })

  describe('ciosIntegration lti deeplinking initiate', () => {
    it('whitelists the parameterised route with SPV_ADMIN and SPV_PUBLISHER role checks', () => {
      const entry = API_LIST.URL['/proxies/v8/ciosIntegration/lti/deeplinking/initiate/:partnerCode']
      expect(entry).toBeDefined()
      expect(entry.checksNeeded).toContain('ROLE_CHECK')
      expect(entry.ROLE_CHECK).toEqual([ROLE.SPV_ADMIN, ROLE.SPV_PUBLISHER])
    })

    it('registers the route as a URL_PATTERN entry', () => {
      expect(API_LIST.URL_PATTERN).toContain('/proxies/v8/ciosIntegration/lti/deeplinking/initiate/:partnerCode')
    })
  })

  describe('cios v2 onboardContent', () => {
    it('whitelists the route with SPV_ADMIN, CBP_ADMIN and SPV_PUBLISHER role checks', () => {
      const entry = API_LIST.URL['/proxies/v8/cios/v2/onboardContent']
      expect(entry).toBeDefined()
      expect(entry.checksNeeded).toEqual(['ROLE_CHECK'])
      expect(entry.ROLE_CHECK).toEqual([ROLE.SPV_ADMIN, ROLE.CBP_ADMIN, ROLE.SPV_PUBLISHER])
    })

    it('is not open to PUBLIC users', () => {
      expect(API_LIST.URL['/proxies/v8/cios/v2/onboardContent'].ROLE_CHECK).not.toContain(ROLE.PUBLIC)
    })

    it('registers the route as a URL_PATTERN entry', () => {
      expect(API_LIST.URL_PATTERN).toContain('/proxies/v8/cios/v2/onboardContent')
    })
  })
})
describe('CB Plan V4 Admin User Dictionary', () => {
  it('whitelists the route with the required admin role checks', () => {
    const entry = API_LIST.URL['/proxies/v8/cbplan/v4/admin/user/dictionary']

    expect(entry).toBeDefined()
    expect(entry.checksNeeded).toContain('ROLE_CHECK')
    expect(entry.ROLE_CHECK).toEqual([
      ROLE.SPV_ADMIN,
      ROLE.STATE_ADMIN,
      ROLE.MDO_LEADER,
      ROLE.MDO_ADMIN,
      ROLE.IGOT_SUPPORT_ADMIN,
    ])
  })

  it('does not allow PUBLIC users', () => {
    const entry = API_LIST.URL['/proxies/v8/cbplan/v4/admin/user/dictionary']

    expect(entry.ROLE_CHECK).not.toContain(ROLE.PUBLIC)
  })

  it('registers the route as a URL_PATTERN entry', () => {
    expect(API_LIST.URL_PATTERN).toContain(
      '/proxies/v8/cbplan/v4/admin/user/dictionary'
    )
  })
})

describe('course v1 batch admin getParticipants', () => {
  const url = '/proxies/v8/course/v1/batch/admin/getParticipants'

  it('whitelists the route with the admin, coordinator, trainer and content creator role checks', () => {
    const entry = API_LIST.URL[url]

    expect(entry).toBeDefined()
    expect(entry.checksNeeded).toEqual(['ROLE_CHECK'])
    expect(entry.ROLE_CHECK).toEqual([
      ROLE.MDO_ADMIN,
      ROLE.MDO_LEADER,
      ROLE.PROGRAM_COORDINATOR,
      ROLE.BP_PROGRAM_TRAINER,
      ROLE.CONTENT_CREATOR,
    ])
  })

  it('allows CONTENT_CREATOR (KB-16532)', () => {
    expect(API_LIST.URL[url].ROLE_CHECK).toContain(ROLE.CONTENT_CREATOR)
  })

  it('does not allow PUBLIC users', () => {
    expect(API_LIST.URL[url].ROLE_CHECK).not.toContain(ROLE.PUBLIC)
  })

  it('registers the route as a URL_PATTERN entry', () => {
    expect(API_LIST.URL_PATTERN).toContain(url)
  })
})

describe('events VOLUNTEER /ngo wrapper routes', () => {
  const ngoWrapperRoutes = [
    '/proxies/v8/user/ngo/events/list',
    '/proxies/v8/user/ngo/events/v2/list',
    '/proxies/v8/user/ngo/event/read',
    '/proxies/v8/eventprogress/v1/ngo/event/state/update',
    '/proxies/v8/certificate/dynamic/v1/ngo/generate',
    '/proxies/v8/event/ngo/batch/enroll',
  ]

  it.each(ngoWrapperRoutes)(
    'whitelists %s with only the VOLUNTEER role check',
    (url) => {
      const entry = API_LIST.URL[url]

      expect(entry).toBeDefined()
      expect(entry.checksNeeded).toContain('ROLE_CHECK')
      expect(entry.ROLE_CHECK).toContain(ROLE.VOLUNTEER)
      expect(entry.ROLE_CHECK).not.toContain(ROLE.PUBLIC)
    }
  )

  it.each(ngoWrapperRoutes)(
    'registers %s as a URL_PATTERN entry',
    (url) => {
      expect(API_LIST.URL_PATTERN).toContain(url)
    }
  )

  const originalRoutesNowPublicOnly = [
    '/proxies/v8/user/events/list/:uid',
    '/proxies/v8/user/events/v2/list/:uid',
    '/proxies/v8/user/event/read/:id',
    '/proxies/v8/eventprogress/v1/event/state/update',
    '/proxies/v8/certificate/dynamic/v1/generate',
    '/proxies/v8/event/batch/enroll',
  ]

  it.each(originalRoutesNowPublicOnly)(
    'no longer allows VOLUNTEER on the original %s (moved to its /ngo wrapper)',
    (url) => {
      const entry = API_LIST.URL[url]

      expect(entry).toBeDefined()
      expect(entry.ROLE_CHECK).toContain(ROLE.PUBLIC)
      expect(entry.ROLE_CHECK).not.toContain(ROLE.VOLUNTEER)
    }
  )
})
