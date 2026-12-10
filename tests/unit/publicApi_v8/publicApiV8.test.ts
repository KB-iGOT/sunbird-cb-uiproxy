jest.mock('axios')

jest.mock('puppeteer', () => ({ launch: jest.fn() }))

jest.mock('../../../src/utils/redis', () => ({
  redis: { get: jest.fn() },
}))

jest.mock('../../../src/utils/logger', () => ({
  logError: jest.fn(),
  logInfo: jest.fn(),
  logWarn: jest.fn(),
}))

jest.mock('../../../src/utils/campaignMicrositeConfig', () => ({
  campaignMicrositeConfigHandler: jest.fn((kind: string, res: { json: (b: object) => void }) => {
    res.json({ campaignConfig: kind })
    return Promise.resolve()
  }),
}))

// Each proxy route answers with the target URL it was created for.
jest.mock('../../../src/utils/proxyCreator', () => ({
  proxyCreatorRoute: jest.fn((router: { all: Function }, targetUrl: string) => {
    router.all('*', (_req: never, res: { json: (b: object) => void }) => res.json({ proxiedTo: targetUrl }))
    return router
  }),
}))

// Sub-routers have their own tests: replace each with a stub that identifies itself.
function stubRouter(name: string) {
  // tslint:disable-next-line: no-var-requires
  const expressLib = require('express')
  const router = expressLib.Router()
  router.all('*', (_req: never, res: { json: (b: object) => void }) => res.json({ marker: name }))
  return { [name]: router }
}
jest.mock('../../../src/publicApi_v8/chatBotTranscoderAPIIntegration', () => stubRouter('chatBotTranscoderAPIIntegration'))
jest.mock('../../../src/publicApi_v8/ntpcAuth', () => stubRouter('ntpcAuth'))
jest.mock('../../../src/publicApi_v8/oilAuth', () => stubRouter('oilAuth'))
jest.mock('../../../src/publicApi_v8/parichayAuth', () => stubRouter('parichayAuth'))
jest.mock('../../../src/publicApi_v8/samlDeeplink', () => stubRouter('samlDeeplink'))
jest.mock('../../../src/publicApi_v8/workallocationPublic', () => stubRouter('workallocationPublic'))
jest.mock('../../../src/publicApi_v8/youtubePlaylist', () => stubRouter('youtubePlaylist'))

import axios from 'axios'
import express from 'express'
import http from 'http'
import supertest from 'supertest'
import { publicApiV8 } from '../../../src/publicApi_v8/publicApiV8'
import { campaignMicrositeConfigHandler } from '../../../src/utils/campaignMicrositeConfig'
import { CONSTANTS } from '../../../src/utils/env'
import { redis } from '../../../src/utils/redis'

// tslint:disable-next-line: no-var-requires
const puppeteer = require('puppeteer')

const mockedAxios = axios as jest.Mocked<typeof axios>
const mockedRedisGet = redis.get as jest.Mock
const BASE = '/public/v8'
const KONG = CONSTANTS.KONG_API_BASE

function buildApp() {
  const app = express()
  app.use(express.json())
  app.use(BASE, publicApiV8)
  return app
}

// One server for the whole file, instead of supertest starting one per request.
let server: http.Server
beforeAll(() => { server = buildApp().listen(0) })
afterAll((done) => { server.close(done) })
const request = () => supertest(server)

describe('publicApiV8', () => {
  describe('simple routes', () => {
    it('GET / reports that the public API is working', async () => {
      const res = await request().get(`${BASE}/`)
      expect(res.status).toBe(200)
      expect(res.body.status).toBe(`Public Api is working fine https base: ${CONSTANTS.HTTPS_HOST}`)
    })

    it('GET /systemDate returns the current time', async () => {
      const before = Date.now()
      const res = await request().get(`${BASE}/systemDate`)
      expect(res.status).toBe(200)
      expect(res.body.systemDate).toBeGreaterThanOrEqual(before)
      expect(res.body.systemDate).toBeLessThanOrEqual(Date.now())
    })

    it.each(['get', 'post'] as const)('%s /liveness returns ok', async (method) => {
      const res = await request()[method](`${BASE}/liveness`)
      expect(res.status).toBe(200)
      expect(res.text).toBe('ok')
    })
  })

  describe('POST /course/batch/cert/download/mobile', () => {
    const url = `${BASE}/course/batch/cert/download/mobile`

    it('returns the decoded SVG with comments stripped', async () => {
      const svg = '<svg><!-- comment-1 --><text>Hi</text></svg>'
      const res = await request().post(url).send({
        outputFormat: 'svg',
        printUri: `data:image/svg+xml,${encodeURIComponent(svg)}`,
      })
      expect(res.status).toBe(200)
      expect(res.headers['content-type']).toMatch(/text\/html/)
      expect(res.text).toBe('<svg><text>Hi</text></svg>')
    })

    it('renders a PDF with puppeteer', async () => {
      const pdf = Buffer.from('%PDF-1.4 fake')
      const page = { goto: jest.fn(), pdf: jest.fn().mockResolvedValue(pdf) }
      const browser = { close: jest.fn(), newPage: jest.fn().mockResolvedValue(page) }
      puppeteer.launch.mockResolvedValue(browser)

      const res = await request().post(url).send({ outputFormat: 'pdf', printUri: 'https://example.com/cert' })

      expect(res.status).toBe(200)
      expect(res.headers['content-type']).toBe('application/pdf')
      expect(res.headers['content-length']).toBe(String(pdf.length))
      expect(page.goto).toHaveBeenCalledWith('https://example.com/cert', { waitUntil: 'networkidle2' })
      expect(page.pdf).toHaveBeenCalledWith(expect.objectContaining({ printBackground: true }))
      expect(browser.close).toHaveBeenCalled()
    })

    it('returns 400 for an unsupported output format', async () => {
      const res = await request().post(url).send({ outputFormat: 'png', printUri: 'x' })
      expect(res.status).toBe(400)
      expect(res.body.error).toBe('Unsupported output format')
    })

    it('forwards the upstream status and data when rendering fails', async () => {
      puppeteer.launch.mockRejectedValue({ response: { data: { error: 'nope' }, status: 503 } })
      const res = await request().post(url).send({ outputFormat: 'pdf', printUri: 'x' })
      expect(res.status).toBe(503)
      expect(res.body).toEqual({ error: 'nope' })
    })

    it('returns 500 with a generic error for an unknown failure', async () => {
      puppeteer.launch.mockRejectedValue(new Error('boom'))
      const res = await request().post(url).send({ outputFormat: 'pdf', printUri: 'x' })
      expect(res.status).toBe(500)
      expect(res.body).toEqual({ error: 'Failed due to unknown reason' })
    })
  })

  describe('campaign microsite config', () => {
    it.each(['portal', 'mobile'])('GET /campaign-microsite/config/%s uses the %s config', async (kind) => {
      const res = await request().get(`${BASE}/campaign-microsite/config/${kind}`)
      expect(res.status).toBe(200)
      expect(res.body).toEqual({ campaignConfig: kind })
      expect(campaignMicrositeConfigHandler).toHaveBeenCalledWith(kind, expect.anything())
    })
  })

  describe('mounted sub-routers', () => {
    it.each([
      ['/workallocation/x', 'workallocationPublic'],
      ['/parichay/x', 'parichayAuth'],
      ['/oil/x', 'oilAuth'],
      ['/ntpc/x', 'ntpcAuth'],
      ['/saml/x', 'samlDeeplink'],
      ['/playlist/x', 'youtubePlaylist'],
      ['/chatbot/v3/mobile/transcoder/x', 'chatBotTranscoderAPIIntegration'],
    ])('%s is handled by %s', async (path, marker) => {
      const res = await request().get(`${BASE}${path}`)
      expect(res.status).toBe(200)
      expect(res.body).toEqual({ marker })
    })
  })

  describe('proxy routes', () => {
    it.each([
      ['/assets/logo.png', `${CONSTANTS.WEB_HOST_PROXY}/web-hosted/web-client-public-assets`],
      ['/org/v1/list', `${KONG}/org/v1/list`],
      ['/org/v1/read', `${KONG}/org/v1/read`],
      ['/org/v2/list', `${KONG}/org/v2/list`],
      ['/halloffame/read', `${KONG}/halloffame/read`],
      ['/walloffame/read', `${KONG}/walloffame/read`],
      ['/public/assessment/v1/question/list', `${KONG}/public/assessment/v1/question/list`],
      ['/public/assessment/v1/read/do_123', `${KONG}/public/assessment/v1/read/:id`],
      ['/public/assessment/v5/question/list', `${KONG}/public/assessment/v5/question/list`],
      ['/public/assessment/v5/read', `${KONG}/public/assessment/v5/read`],
      ['/public/assessment/v5/assessment/submit', `${KONG}/public/assessment/v5/assessment/submit`],
      ['/public/assessment/v4/assessment/submit', `${KONG}/public/assessment/v4/assessment/submit`],
      ['/public/assessment/v5/result', `${KONG}/public/assessment/v5/result`],
      ['/public/assessment/v7/result', `${KONG}/public/assessment/v7/result`],
      ['/forms/v2/getApplicationsById', `${KONG}/forms/v2/getApplicationsById`],
    ])('%s proxies to %s', async (path, target) => {
      const res = await request().post(`${BASE}${path}`).send({})
      expect(res.status).toBe(200)
      expect(res.body).toEqual({ proxiedTo: target })
    })
  })

  describe('GET /public/forms/v2/getFormById', () => {
    const url = `${BASE}/public/forms/v2/getFormById`

    it('forwards the query and headers and returns the upstream response', async () => {
      mockedAxios.get.mockResolvedValue({ data: { form: 1 }, status: 200 })
      const res = await request().get(url).query({ id: 'f1' }).set('x-custom', 'yes')
      expect(res.status).toBe(200)
      expect(res.body).toEqual({ form: 1 })
      expect(mockedAxios.get).toHaveBeenCalledWith(
        `${KONG}/public/forms/v2/getFormById`,
        expect.objectContaining({
          headers: expect.objectContaining({ 'x-custom': 'yes' }),
          params: { id: 'f1' },
        })
      )
    })

    it('passes through a non-200 upstream status', async () => {
      mockedAxios.get.mockResolvedValue({ data: { missing: true }, status: 204 })
      const res = await request().get(url)
      expect(res.status).toBe(204)
    })

    it('returns 500 with an error body when the upstream call fails', async () => {
      mockedAxios.get.mockRejectedValue(new Error('down'))
      const res = await request().get(url)
      expect(res.status).toBe(500)
      expect(res.body).toEqual({
        responseCode: 'ERROR',
        result: { message: CONSTANTS.INTERNAL_SERVER_ERR_MSG },
      })
    })
  })

  describe('POST /public/forms/v2/saveFormSubmit', () => {
    const url = `${BASE}/public/forms/v2/saveFormSubmit`

    it('sends the body with the API key and returns 200 on OK', async () => {
      mockedAxios.post.mockResolvedValue({ data: { responseCode: 'OK' } })
      const res = await request().post(url).send({ answer: 42 })
      expect(res.status).toBe(200)
      expect(res.body).toEqual({ responseCode: 'OK' })
      const [calledUrl, body, config] = mockedAxios.post.mock.calls[0]
      expect(calledUrl).toBe(`${KONG}/public/forms/v2/saveFormSubmit`)
      expect(body).toEqual({ answer: 42 })
      expect(config!.headers!.Authorization).toBe(CONSTANTS.SB_API_KEY)
    })

    it.each([[{ responseCode: 'CLIENT_ERROR' }], [{}]])('returns 400 when the upstream responds with %p', async (data) => {
      mockedAxios.post.mockResolvedValue({ data })
      const res = await request().post(url).send({})
      expect(res.status).toBe(400)
      expect(res.body).toEqual(data)
    })

    it('returns 500 when the upstream call fails', async () => {
      mockedAxios.post.mockRejectedValue(new Error('down'))
      const res = await request().post(url).send({})
      expect(res.status).toBe(500)
      expect(res.text).toBe(CONSTANTS.INTERNAL_SERVER_ERR_MSG)
    })
  })

  describe.each([
    ['/careers/list', 'Jobs'],
    ['/tenders/list', 'Tenders'],
  ])('GET %s', (path, category) => {
    it(`searches live ${category} content and returns 200 on OK`, async () => {
      mockedAxios.post.mockResolvedValue({ data: { responseCode: 'ok', result: [] } })
      const res = await request().get(`${BASE}${path}`)
      expect(res.status).toBe(200)
      const [calledUrl, body, config] = mockedAxios.post.mock.calls[0]
      expect(calledUrl).toBe(`${KONG}/composite/v4/search`)
      // tslint:disable-next-line: no-any
      expect((body as any).request.filters).toEqual({ resourceCategory: category, status: ['Live'] })
      expect(config!.headers!.Authorization).toBe(CONSTANTS.SB_API_KEY)
    })

    it('returns 400 when the upstream response is not OK', async () => {
      mockedAxios.post.mockResolvedValue({ data: { responseCode: 'SERVER_ERROR' } })
      const res = await request().get(`${BASE}${path}`)
      expect(res.status).toBe(400)
    })

    it('returns 500 when the upstream call fails', async () => {
      mockedAxios.post.mockRejectedValue(new Error('down'))
      const res = await request().get(`${BASE}${path}`)
      expect(res.status).toBe(500)
      expect(res.text).toBe(CONSTANTS.INTERNAL_SERVER_ERR_MSG)
    })
  })

  describe('POST /designation/search', () => {
    const url = `${BASE}/designation/search`

    it('applies defaults and searches active designations', async () => {
      mockedAxios.post.mockResolvedValue({ data: { responseCode: 'OK' } })
      const res = await request().post(url).send({})
      expect(res.status).toBe(200)
      const [calledUrl, body, config] = mockedAxios.post.mock.calls[0]
      expect(calledUrl).toBe(`${KONG}/designation/search`)
      expect(body).toEqual({
        filterCriteriaMap: { status: CONSTANTS.ACTIVE },
        pageNumber: 0,
        pageSize: 20,
        requestedFields: [],
        searchString: undefined,
      })
      expect(config!.headers!.Authorization).toBe(CONSTANTS.SB_API_KEY)
    })

    it('passes through valid values, converting numeric strings', async () => {
      mockedAxios.post.mockResolvedValue({ data: { responseCode: 'OK' } })
      const res = await request().post(url).send({
        pageNumber: '3',
        pageSize: '50',
        requestedFields: ['name'],
        searchString: 'officer',
      })
      expect(res.status).toBe(200)
      expect(mockedAxios.post.mock.calls[0][1]).toEqual(expect.objectContaining({
        pageNumber: 3,
        pageSize: 50,
        requestedFields: ['name'],
        searchString: 'officer',
      }))
    })

    it('replaces a non-array requestedFields with an empty array', async () => {
      mockedAxios.post.mockResolvedValue({ data: { responseCode: 'OK' } })
      await request().post(url).send({ requestedFields: 'name' })
      // tslint:disable-next-line: no-any
      expect((mockedAxios.post.mock.calls[0][1] as any).requestedFields).toEqual([])
    })

    it.each([
      ['a non-string searchString', { searchString: 123 }, CONSTANTS.SEARCH_STRING_TYPE_ERR_MSG],
      ['a searchString shorter than 2', { searchString: 'a' }, CONSTANTS.SEARCH_STRING_LENGTH_ERR_MSG],
      ['a searchString longer than 50', { searchString: 'a'.repeat(51) }, CONSTANTS.SEARCH_STRING_LENGTH_ERR_MSG],
      ['a searchString with special characters', { searchString: 'ab*' }, CONSTANTS.SEARCH_STRING_INVALID_CHAR_ERR_MSG],
      ['a searchString with a boolean operator', { searchString: 'a AND b' }, CONSTANTS.SEARCH_STRING_INVALID_CHAR_ERR_MSG],
      ['pageSize 0', { pageSize: 0 }, CONSTANTS.PAGE_SIZE_ERR_MSG],
      ['pageSize 101', { pageSize: 101 }, CONSTANTS.PAGE_SIZE_ERR_MSG],
      ['a non-numeric pageSize', { pageSize: 'abc' }, CONSTANTS.PAGE_SIZE_ERR_MSG],
      ['pageNumber -1', { pageNumber: -1 }, CONSTANTS.PAGE_NUMBER_ERR_MSG],
      ['pageNumber 10001', { pageNumber: 10001 }, CONSTANTS.PAGE_NUMBER_ERR_MSG],
      ['a non-numeric pageNumber', { pageNumber: 'abc' }, CONSTANTS.PAGE_NUMBER_ERR_MSG],
    ])('returns 400 for %s', async (_label, body, message) => {
      const res = await request().post(url).send(body)
      expect(res.status).toBe(400)
      expect(res.body).toEqual({ message })
      expect(mockedAxios.post).not.toHaveBeenCalled()
    })

    it('accepts the boundary values', async () => {
      mockedAxios.post.mockResolvedValue({ data: { responseCode: 'OK' } })
      const res = await request().post(url).send({ pageNumber: 10000, pageSize: 100, searchString: 'ab' })
      expect(res.status).toBe(200)
    })

    it('returns 400 when the upstream response is not OK', async () => {
      mockedAxios.post.mockResolvedValue({ data: { responseCode: 'FAILED' } })
      const res = await request().post(url).send({})
      expect(res.status).toBe(400)
    })

    it('returns 500 when the upstream call fails', async () => {
      mockedAxios.post.mockRejectedValue(new Error('down'))
      const res = await request().post(url).send({})
      expect(res.status).toBe(500)
      expect(res.text).toBe(CONSTANTS.INTERNAL_SERVER_ERR_MSG)
    })
  })

  describe('POST /public/content/search', () => {
    const url = `${BASE}/public/content/search`

    it('searches public Case Study content with the given paging', async () => {
      mockedAxios.post.mockResolvedValue({ data: { responseCode: 'OK' } })
      const res = await request().post(url).send({ request: { limit: 10, offset: 20 } })
      expect(res.status).toBe(200)
      const [calledUrl, body] = mockedAxios.post.mock.calls[0]
      expect(calledUrl).toBe(`${KONG}/composite/v4/search`)
      // tslint:disable-next-line: no-any
      const sent = (body as any).request
      expect(sent.limit).toBe(10)
      expect(sent.offset).toBe(20)
      expect(sent.filters).toEqual({
        additionalTags: ['Public Course'],
        courseCategory: 'Case Study',
        resourceCategory: 'Case Study',
        status: ['Live'],
      })
    })

    it('returns 400 when the upstream response is not OK', async () => {
      mockedAxios.post.mockResolvedValue({ data: { responseCode: 'FAILED' } })
      const res = await request().post(url).send({ request: {} })
      expect(res.status).toBe(400)
    })

    it('returns 500 when the upstream call fails', async () => {
      mockedAxios.post.mockRejectedValue(new Error('down'))
      const res = await request().post(url).send({ request: {} })
      expect(res.status).toBe(500)
    })
  })

  describe.each([
    ['/org/hierarchy/search', `${KONG}/org/hierarchy/search`],
    ['/org/hierarchy/ministry/search', `${KONG}/org/hierarchy/ministry/search`],
    ['/org/hierarchy/state/search', `${KONG}/org/hierarchy/state/search`],
  ])('POST %s', (path, target) => {
    it('forwards the body and headers and returns 200 on OK', async () => {
      mockedAxios.post.mockResolvedValue({ data: { responseCode: 'OK', result: { orgs: [] } } })
      const res = await request().post(`${BASE}${path}`).set('x-custom', 'yes').send({ q: 1 })
      expect(res.status).toBe(200)
      expect(res.body).toEqual({ responseCode: 'OK', result: { orgs: [] } })
      const [calledUrl, body, config] = mockedAxios.post.mock.calls[0]
      expect(calledUrl).toBe(target)
      expect(body).toEqual({ q: 1 })
      expect(config!.headers!['x-custom']).toBe('yes')
    })

    it('returns 400 when the upstream response is not OK', async () => {
      mockedAxios.post.mockResolvedValue({ data: { responseCode: 'FAILED' } })
      const res = await request().post(`${BASE}${path}`).send({})
      expect(res.status).toBe(400)
    })

    it('returns 500 when the upstream call fails', async () => {
      mockedAxios.post.mockRejectedValue(new Error('down'))
      const res = await request().post(`${BASE}${path}`).send({})
      expect(res.status).toBe(500)
      expect(res.text).toBe(CONSTANTS.INTERNAL_SERVER_ERR_MSG)
    })
  })

  describe('GET /igot/consumption/status', () => {
    const url = `${BASE}/igot/consumption/status`

    it('returns the counts from redis', async () => {
      const values: { [key: string]: string } = {
        dashboard_completed_count: '300',
        lp_completed_yesterday_count: '4',
        lp_es_live_course_count: '100',
        lp_es_user_count: '200',
        lp_monthly_active_users: '50',
      }
      mockedRedisGet.mockImplementation((key: string) => Promise.resolve(values[key]))
      const res = await request().get(url)
      expect(res.status).toBe(200)
      expect(res.body).toEqual({
        id: 'igot.consumption.stats',
        responseCode: 'OK',
        result: {
          response: {
            courseProgramCompletionCount: '300',
            courseProgramCompletionYesterdayCount: '4',
            courses: '100',
            karmayogiOnboarded: '200',
            monthyActiveUsers: '50',
          },
        },
      })
    })

    it('defaults missing counts to "0"', async () => {
      mockedRedisGet.mockResolvedValue(null)
      const res = await request().get(url)
      expect(res.status).toBe(200)
      expect(Object.values(res.body.result.response)).toEqual(['0', '0', '0', '0', '0'])
    })

    it('returns 500 when redis fails', async () => {
      mockedRedisGet.mockRejectedValue(new Error('redis down'))
      const res = await request().get(url)
      expect(res.status).toBe(500)
      expect(res.text).toBe(CONSTANTS.INTERNAL_SERVER_ERR_MSG)
    })
  })
})
