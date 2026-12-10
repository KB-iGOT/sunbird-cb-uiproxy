// Runs the real isAllowed middleware against the real API_LIST (unlike apiWhiteList.test.ts,
// which mocks the list), to prove the role gate on admin getParticipants end to end.
jest.mock('../../../src/utils/custom-keycloak', () => ({
  deauthenticateKeycloakSession: jest.fn().mockResolvedValue(undefined),
}))

import { isAllowed } from '../../../src/utils/apiWhiteList'
import { CONSTANTS } from '../../../src/utils/env'
import { ROLE } from '../../../src/utils/roles'

const URL = '/proxies/v8/course/v1/batch/admin/getParticipants'

// tslint:disable-next-line: no-any
function buildRes(): any {
  // tslint:disable-next-line: no-any
  const res: any = {}
  res.status = jest.fn().mockReturnValue(res)
  res.send = jest.fn().mockReturnValue(res)
  res.end = jest.fn().mockReturnValue(res)
  res.setHeader = jest.fn().mockReturnValue(res)
  res.redirect = jest.fn().mockReturnValue(res)
  res.get = jest.fn().mockReturnValue('host.example.com')
  return res
}

async function callWithRoles(userRoles: string[]) {
  const next = jest.fn()
  const res = buildRes()
  const req = { get: jest.fn().mockReturnValue('host.example.com'), path: URL, session: { userRoles } }
  isAllowed()(req as never, res, next)
  // executeChecks resolves asynchronously
  await new Promise((resolve) => setImmediate(resolve))
  return { next, res }
}

describe('admin getParticipants whitelist (real API_LIST)', () => {
  beforeAll(() => {
    // tslint:disable-next-line: no-any
    (CONSTANTS as any).PORTAL_API_WHITELIST_CHECK = 'true'
  })

  it('allows a user whose only role is CONTENT_CREATOR (KB-16532)', async () => {
    const { next, res } = await callWithRoles([ROLE.CONTENT_CREATOR])
    expect(next).toHaveBeenCalledTimes(1)
    expect(res.status).not.toHaveBeenCalled()
  })

  it.each([
    ROLE.MDO_ADMIN,
    ROLE.MDO_LEADER,
    ROLE.PROGRAM_COORDINATOR,
    ROLE.BP_PROGRAM_TRAINER,
  ])('still allows %s', async (role) => {
    const { next } = await callWithRoles([role])
    expect(next).toHaveBeenCalledTimes(1)
  })

  it('allows CONTENT_CREATOR alongside other roles', async () => {
    const { next } = await callWithRoles([ROLE.PUBLIC, ROLE.CONTENT_CREATOR])
    expect(next).toHaveBeenCalledTimes(1)
  })

  it.each([
    [[ROLE.PUBLIC]],
    [[ROLE.CONTENT_REVIEWER]],
  ])('responds 403 for roles %p', async (roles) => {
    const { next, res } = await callWithRoles(roles)
    expect(next).not.toHaveBeenCalled()
    expect(res.status).toHaveBeenCalledWith(403)
  })
})
