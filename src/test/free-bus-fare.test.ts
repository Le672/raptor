import { describe, expect, it, vi } from "vitest";
import { parseFlatBusPrice, quoteFreeBusFare } from "../../functions/_lib/free-bus-fare";

const changsha = ["福元路大桥西", "滨江景观道佑母塘路口", "长郡滨江中学", "坦山公园", "茶子山小区", "银杉路茶子山路口", "石岭塘", "观沙岭街道办事处", "观沙岭地铁站", "银盆岭", "六沟垅地铁站", "六沟垅", "四水厂", "望月湖小区", "潇湘大道溁湾路口", "橘子洲大桥西", "新民学会旧址", "五一广场（恒企会计培训）", "芙蓉广场地铁站", "韭菜园", "乔庄", "袁家岭", "省公安厅", "晓园路", "长沙火车站（北坪）"];
const shanghai = ["东长治路公平路", "公平路东长治路", "海门路周家嘴路", "周家嘴路新建路", "海宁路吴淞路", "海宁路四川北路", "天目东路浙江北路", "天目中路晋元路", "天目中路大统路（上海火车站）", "天目西路恒丰路", "长寿路西康路", "长寿路常德路", "长寿路叶家宅路", "曹家渡（长寿路）", "曹家渡（长宁路）", "长宁路江苏路", "中山公园（长宁路）", "中山公园地铁站"];
const beijing = ["首钢园公交场站", "新首钢", "老古城", "石景山古城", "京燕饭店", "京原路口东", "老山", "地铁八宝山站", "八宝山", "玉泉路口西", "永定路口东", "五棵松桥西", "沙沟路口西", "东翠路口", "万寿路口西", "翠微路口", "公主坟", "军事博物馆", "木樨地西", "工会大楼", "南礼士路", "复兴门内", "西单路口东", "天安门西", "天安门东", "东单路口西", "北京站口东", "日坛路", "永安里路口西", "大北窑西", "大北窑东", "郎家园", "四惠枢纽站"];
const now = new Date("2026-12-09T02:10:00Z");
const query = { city: "长沙", date: "2026-12-09", line: "401路", boarding: changsha[1], alighting: changsha[3], direction: 1 };
const payload = (city = "长沙", line = "401路", names = changsha, price = "2元") => ({ code: 0, msg: "成功", request_id: "recorded-sample", data: { city, keyword: line.replace(/路$/, ""), line, direction: 1, start: names[0], end: names.at(-1), price, first_time: "05:50", last_time: "21:30", stop_count: names.length, stops: names.map((name, index) => ({ order: index + 1, name })), has_reverse: true, updated_at: "2026-12-09 10:07:59" } });
const fetcherFor = (body: unknown, status = 200) => vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } }));

describe("anonymous public bus detail provider", () => {
  it("matches exact line and boarding/alighting against the real Changsha full stop sequence", async () => {
    const fetcher = fetcherFor(payload());
    const result = await quoteFreeBusFare(query, fetcher, now);
    expect(result.quote).toMatchObject({ amount: 2, currency: "CNY", kind: "public-third-party", city: "长沙", line: "401路", boarding: query.boarding, alighting: query.alighting, direction: 1, boardingOrder: 2, alightingOrder: 4, charging: "flat-per-boarding", sourcePrice: "2元", sourceUpdatedAt: "2026-12-09 10:07:59", operationVerified: false });
    const [url, init] = fetcher.mock.calls[0];
    expect(String(url)).toBe("https://v1.apizero.cn/api/bus-realtime");
    expect(init).toMatchObject({ method: "POST", redirect: "error", headers: { Accept: "application/json", "Content-Type": "application/json" } });
    expect(JSON.parse(String(init?.body))).toEqual({ type: "line", city: "长沙", line: "401路", direction: 1 });
    expect(JSON.stringify(init)).not.toMatch(/authorization|api_key|apikey|referer|user-agent/i);
    expect(result.reason).toContain("5次");
    expect(result.quote?.stops).toEqual(changsha.slice(1, 4));
  });

  it("also handles the actual Shanghai 13 bus full detail fields", async () => {
    const result = await quoteFreeBusFare({ ...query, city: "上海市", line: "13", boarding: shanghai[0], alighting: shanghai.at(-1) }, fetcherFor(payload("上海", "13路", shanghai)), now);
    expect(result.quote).toMatchObject({ city: "上海", line: "13路", amount: 2, boardingOrder: 1, alightingOrder: 18 });
  });

  it("rejects actual Beijing 1 price range rather than returning 2 or 7 yuan", async () => {
    const result = await quoteFreeBusFare({ ...query, city: "北京", line: "1路", boarding: beijing[0], alighting: beijing.at(-1) }, fetcherFor(payload("北京", "1路", beijing, "2~7元")), now);
    expect(result.quote).toBeNull();
    expect(result.reason).toContain("分段");
  });

  it.each(["2~7元", "2-7元", "2至7元", "2元起", "最高7元", "起步2元，全程7元", "2元/公里", "空调2元，非空调1元", "2元（分段）", "2", 2, null, "-2元", "1.234元", "免费", "¥2"])("rejects an ambiguous tariff: %s", price => {
    expect(parseFlatBusPrice(price)).toBeNull();
  });

  it("accepts only a single exact yuan tariff", () => {
    expect(parseFlatBusPrice("2元")).toBe(2);
    expect(parseFlatBusPrice("一票制2.50元")).toBe(2.5);
  });

  it("rejects line/city/direction mismatch, incomplete detail and ambiguous stops", async () => {
    for (const change of [{ city: "上海" }, { line: "401支线" }, { direction: 2 }, { stop_count: 24 }, { start: "错误站" }, { end: "错误站" }, { price: null }, { stops: [] }, { stops: payload().data.stops.slice(1) }, { updated_at: "2026-12-08 10:07:59" }, { updated_at: "2026-12-09 11:07:59" }]) {
      const body = payload(); Object.assign(body.data, change);
      expect((await quoteFreeBusFare(query, fetcherFor(body), now)).quote).toBeNull();
    }
    const duplicate = payload(); duplicate.data.stops[4].name = query.boarding;
    expect((await quoteFreeBusFare(query, fetcherFor(duplicate), now)).quote).toBeNull();
    const badOrder = payload(); badOrder.data.stops[1].order = 9;
    expect((await quoteFreeBusFare(query, fetcherFor(badOrder), now)).quote).toBeNull();
  });

  it("never infers reverse direction, platform aliases or skipped supplied stops", async () => {
    for (const change of [{ boarding: query.alighting, alighting: query.boarding }, { boarding: "滨江景观道佑母塘路口站" }, { boarding: query.alighting }, { stops: [query.boarding, query.alighting] }]) {
      expect((await quoteFreeBusFare({ ...query, ...change }, fetcherFor(payload()), now)).quote).toBeNull();
    }
    expect((await quoteFreeBusFare({ ...query, stops: changsha.slice(1, 4) }, fetcherFor(payload()), now)).quote?.amount).toBe(2);
  });

  it("does not issue network requests for invalid, historical or future queries", async () => {
    const fetcher = fetcherFor(payload());
    for (const value of [null, {}, { ...query, direction: 0 }, { ...query, date: "2026-02-30" }, { ...query, date: "2026-12-08" }, { ...query, date: "2026-12-10" }, { ...query, stops: [1, 2] }, { ...query, city: "https://evil.test" }]) {
      expect((await quoteFreeBusFare(value, fetcher, now)).quote).toBeNull();
    }
    expect(fetcher).not.toHaveBeenCalled();
  });

  it.each([403, 429])("stops without retries when the endpoint returns %s", async status => {
    const fetcher = fetcherFor({ code: status }, status);
    expect((await quoteFreeBusFare(query, fetcher, now)).quote).toBeNull();
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it("rejects HTTP-200 CAPTCHA and ambiguous business errors", async () => {
    for (const body of [{ result: { anti_session: { need_recaptcha: true } }, error: 0 }, { code: 4000, msg: "未找到唯一线路，候选：11路内圈路、11路外圈路、13路", data: null }, { ...payload(), code: 401 }, { ...payload(), msg: "需要验证码" }]) {
      const fetcher = fetcherFor(body);
      expect((await quoteFreeBusFare(query, fetcher, now)).quote).toBeNull();
      expect(fetcher).toHaveBeenCalledTimes(1);
    }
  });

  it("fails closed on HTML, malformed JSON, oversized data and network errors", async () => {
    const responses = [new Response("<html>CAPTCHA</html>", { headers: { "Content-Type": "text/html" } }), new Response("{"), new Response(" ".repeat(262145))];
    for (const response of responses) expect((await quoteFreeBusFare(query, vi.fn<typeof fetch>().mockResolvedValue(response), now)).quote).toBeNull();
    expect((await quoteFreeBusFare(query, vi.fn<typeof fetch>().mockRejectedValue(new Error("offline")), now)).quote).toBeNull();
  });
});
