// 在已登录的商家后台页面里执行（Playwright browser_evaluate）。
// 用法：把 __MONTH__ 替换成 YYYY-MM，整段作为 function 传入，filename 指向 raw json 落盘路径。
// 做法和人工查报表一样：点左侧菜单 → 选整月 → 点「查询」→ 翻页，由网页自己加载数据，脚本只整理查询结果。
// 不读取 cookie、登录令牌或请求内容，也不自己调用后台接口。
// 取四份数据，全部只保留统计用字段，不带用户昵称/手机号/用户 ID：
//   list          销售汇总（商品级）：支付时间、全时段、不拆套餐、不合并同名
//   report_days   营业报表（按营业日）：订单数、新老客单、储值、支付方式
//   ledger        余额流水：时间、金额、变化后余额、备注；ledger_summary 含期末余额
//   big_orders    当月已支付、金额 ≥ 阈值的订单（异常候选）
async () => {
  const MONTH = '__MONTH__';
  const BIG_ORDER_MIN = 10000;
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(MONTH)) return { error: 'BAD_MONTH', month: MONTH };
  const [y, m] = MONTH.split('-').map(Number);
  const lastDay = new Date(y, m, 0).getDate();
  const day0 = `${MONTH}-01`, day1 = `${MONTH}-${String(lastDay).padStart(2, '0')}`;
  const start = `${day0} 00:00:00`, end = `${day1} 23:59:59`;
  const PAGES = {
    sales: { menu: '销售汇总', path: '/data/classify_item_data' },
    report: { menu: '营业报表', path: '/report' },
    ledger: { menu: '余额统计', path: '/recharge_statistics/index' },
    orders: { menu: '订单列表', path: '/po_v/get_order_list' },
  };

  /* UI-BEGIN 页面操作（test_fetch.mjs 会用假页面替换这一段） */
  const createUi = () => {
    const sleep = ms => new Promise(r => setTimeout(r, ms));
    const visible = e => !!e && e.offsetParent !== null;
    const shown = (sel, root = document) => [...root.querySelectorAll(sel)].filter(visible);
    const text = e => (e.innerText || '').trim();
    const main = () => document.querySelector('.app-main') || document.querySelector('#app');
    const until = async (test, code, ms = 30000) => {
      for (let t = 0; t < ms; t += 100) { const v = test(); if (v) return v; await sleep(100); }
      throw new Error(code);
    };
    const menuItem = name => [...document.querySelectorAll('.el-menu-item')].find(e => (e.textContent || '').trim() === name);

    // 记录网页自己加载的查询结果；只看结果，不看请求内容
    const state = {};
    for (const k of Object.keys(PAGES)) state[k] = { pending: 0, results: [] };
    const originalOpen = XMLHttpRequest.prototype.open;
    XMLHttpRequest.prototype.open = function (method, url) {
      const path = String(url).split('?')[0].split('index.php')[1];
      const key = Object.keys(PAGES).find(k => PAGES[k].path === path);
      if (key) {
        const s = state[key]; s.pending++;
        this.addEventListener('loadend', () => {
          s.pending--;
          let data = null;
          try { data = JSON.parse(this.responseText); } catch (e) { /* 下面统一报错 */ }
          s.results.push({ status: this.status, data });
        });
      }
      return originalOpen.apply(this, arguments);
    };
    const idle = key => until(() => state[key].pending === 0, `PAGE_TIMEOUT: ${PAGES[key].menu}`);
    const resultOf = async (key, action) => {
      await idle(key);
      state[key].results.length = 0;
      action();
      await until(() => state[key].results.length && state[key].pending === 0, `PAGE_TIMEOUT: ${PAGES[key].menu}`);
      return state[key].results.at(-1);
    };
    const typeInto = (input, value) => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, value);
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new Event('change', { bubbles: true }));
    };
    // 其他筛选条件必须是默认值，否则取到的不是全量
    const checkFilters = key => {
      const bad = () => { throw new Error(`FILTER_NOT_DEFAULT: ${PAGES[key].menu}`); };
      const selects = shown('.el-select', main()).filter(e => !e.closest('.el-pagination')).map(e => e.querySelector('input')?.value);
      if (key === 'sales' && (shown('.el-checkbox.is-checked', main()).length || selects.some(v => v && v !== '全部'))) bad();
      if (key === 'report' && selects.some(v => v && v !== '按日期')) bad();
      if (key === 'ledger' && selects.some(v => v && v !== '全部')) bad();
      if ((key === 'ledger' || key === 'orders') &&
          shown('input[placeholder*="昵称"],input[placeholder*="订单编号"],input[placeholder*="分销员"]', main()).some(i => i.value)) bad();
    };
    const pager = () => shown('.el-pagination', main())[0];

    return {
      ready: () => location.origin === 'https://zhyx.eingdong.com' && location.hash !== '#/login' && !!menuItem(PAGES.sales.menu),
      async query(key, from, to) {
        const { menu } = PAGES[key];
        const item = menuItem(menu);
        if (!item) throw new Error(`MENU_MISSING: ${menu}`);
        const before = location.hash;
        item.click();
        if (!item.classList.contains('is-active')) await until(() => location.hash !== before, `PAGE_TIMEOUT: ${menu}`);
        await sleep(800); // 等旧页面移除
        const editor = await until(() => shown('.el-range-editor', main())[0], `PAGE_CHANGED: ${menu} 找不到日期框`);
        await sleep(500); await idle(key);
        const [a, b] = editor.querySelectorAll('input');
        a.focus(); a.click();
        const panel = await until(() => shown('.el-picker-panel')[0], `PAGE_CHANGED: ${menu} 打不开日期`);
        typeInto(a, from); await sleep(200);
        typeInto(b, to); await sleep(200);
        const ok = shown('.el-picker-panel__footer button', panel).find(x => text(x) === '确定');
        if (ok) ok.click(); else document.body.click();
        await until(() => !visible(panel), `PAGE_CHANGED: ${menu} 日期没有确认`, 5000).catch(() => document.body.click());
        await sleep(300);
        const checkDates = () => { if (a.value !== from || b.value !== to) throw new Error(`DATE_NOT_APPLIED: ${menu} ${a.value} ~ ${b.value}`); };
        checkDates(); checkFilters(key);
        const button = shown('button', main()).find(x => text(x) === '查询');
        if (!button) throw new Error(`PAGE_CHANGED: ${menu} 找不到查询按钮`);
        const result = await resultOf(key, () => button.click());
        checkDates();
        return result;
      },
      // 切到每页最多条数；没有可切换的选项时返回 null
      async largestPage(key) {
        const input = pager()?.querySelector('.el-pagination__sizes input');
        if (!input) return null;
        input.click(); await sleep(500);
        const options = shown('.el-select-dropdown__item').filter(x => /^\d+条\/页$/.test(text(x)));
        const best = options.sort((p, q) => parseInt(text(q)) - parseInt(text(p)))[0];
        if (!best || best.classList.contains('selected')) { input.click(); return null; }
        return resultOf(key, () => best.click());
      },
      async next(key) {
        const button = pager()?.querySelector('.btn-next');
        if (!button || button.disabled) return null;
        return resultOf(key, () => button.click());
      },
      close() { XMLHttpRequest.prototype.open = originalOpen; },
    };
  };
  /* UI-END */

  const ui = createUi();
  const check = (key, result, needStatus = true) => {
    const { menu } = PAGES[key];
    if (result.status !== 200) throw new Error(`HTTP_STATUS: ${menu} ${result.status}`);
    const d = result.data;
    if (!d) throw new Error(`API_SCHEMA: ${menu} not json`);
    if ((needStatus || d.status !== undefined) && String(d.status) !== '1') throw new Error(`API_STATUS: ${menu} ${d.status}`);
    if (!Array.isArray(d.list)) throw new Error(`API_SCHEMA: ${menu} list missing`);
    return d;
  };
  // 翻完所有页；条数缺失、中途变化、重复页或翻不完都直接失败
  const allPages = async (key, needStatus) => {
    let first = check(key, await ui.query(key, start, end), needStatus);
    const larger = await ui.largestPage(key);
    if (larger) first = check(key, larger, needStatus);
    const total = first.count == null || first.count === '' ? NaN : Number(first.count);
    if (!Number.isInteger(total) || total < 0) throw new Error(`API_TOTAL_MISSING: ${PAGES[key].menu}`);
    const rows = [], seen = new Set();
    let d = first, pages = 0;
    for (;;) {
      pages++;
      if (Number(d.count) !== total) throw new Error(`API_TOTAL_CHANGED: ${PAGES[key].menu}`);
      const fingerprint = JSON.stringify(d.list);
      if (d.list.length && seen.has(fingerprint)) throw new Error(`PAGINATION_IGNORED: ${PAGES[key].menu}`);
      seen.add(fingerprint); rows.push(...d.list);
      if (rows.length > total) throw new Error(`API_TOTAL_MISMATCH: ${PAGES[key].menu}`);
      if (rows.length === total) return { first, rows, pages };
      if (!d.list.length) throw new Error(`INCOMPLETE_PAGES: ${PAGES[key].menu}`);
      if (pages >= 300) throw new Error(`PAGE_LIMIT: ${PAGES[key].menu}`);
      const following = await ui.next(key);
      if (!following) throw new Error(`INCOMPLETE_PAGES: ${PAGES[key].menu}`);
      d = check(key, following, needStatus);
    }
  };
  const cents = v => Math.round(Number(v || 0) * 100);
  const sum = (rows, f) => rows.reduce((a, r) => a + f(r), 0);

  try {
    if (!ui.ready()) return { error: 'NOT_LOGGED_IN', hint: '请先在这个浏览器窗口里登录商家后台' };

    // 1) 销售汇总（页面一次显示全部商品，不分页）
    const d = check('sales', await ui.query('sales', start, end));
    if (d.page_size != null && d.list.length >= Number(d.page_size)) throw new Error('INCOMPLETE_SALES: 达到单页上限');
    const headline = (d.total_list || []).find(t => String(t.title).startsWith('商品销售总额'));
    if (!headline || cents(headline.value) !== sum(d.list, r => cents(r.sum_total))) throw new Error('SALES_TOTAL_MISMATCH: 明细合计与页面顶部销售总额不一致');

    // 2) 营业报表（一天一行）
    const REPORT_FIELDS = ['date', 'order_count', 'order_total', 'order_refund_total', 'order_total_balance', 'order_refund_balance',
      'order_total_wechat', 'order_total_alipay', 'order_total_offline', 'new_user_order_count', 'patrons_user_order_count',
      'visit_total', 'visit_new', 'topup_count', 'topup_total', 'topup_gift', 'cashier_count', 'cashier_total', 'cashier_total_balance',
      'order_count_ts', 'order_count_zq', 'order_total_coupon'];
    const report_days = check('report', await ui.query('report', day0, day1)).list.map(x => Object.fromEntries(REPORT_FIELDS.map(k => [k, x[k]])));
    const dates = new Set(report_days.map(x => x.date));
    if (report_days.length !== lastDay || dates.size !== lastDay ||
        Array.from({ length: lastDay }, (_, i) => `${MONTH}-${String(i + 1).padStart(2, '0')}`).some(x => !dates.has(x))) throw new Error('INCOMPLETE_REPORT_DAYS');
    // 销售汇总的结果里没有日期，用营业报表交叉核对，防止取到别的月份
    const net = sum(report_days, r => cents(r.order_total) - cents(r.order_refund_total));
    const sold = sum(d.list, r => cents(r.real_total));
    if (Math.abs(net - sold) > Math.max(50000, Math.abs(net) * 0.02)) throw new Error(`SALES_REPORT_MISMATCH: 销售汇总 ${sold / 100}，营业报表 ${net / 100}`);

    // 3) 余额流水
    const lg = await allPages('ledger', true);
    if (lg.rows.some(x => !String(x.add_time).startsWith(MONTH))) throw new Error('LEDGER_OUTSIDE_MONTH');
    const ledger = lg.rows.map(x => ({ time: x.add_time, amount: x.amount, after: x.amount_after, remark: x.remark }));

    // 4) 大额订单：翻完当月订单，只留 ≥ 阈值的
    const orders = await allPages('orders', false);
    if (orders.rows.some(x => !String(x.addTime).startsWith(MONTH))) throw new Error('ORDER_OUTSIDE_MONTH');
    const reported = sum(report_days, r => Number(r.order_count || 0));
    if (orders.rows.length < reported * 0.98) throw new Error(`INCOMPLETE_ORDERS: 订单列表 ${orders.rows.length}，营业报表 ${reported}`);
    const big_orders = [];
    for (const x of orders.rows) {
      if (Number(x.total) < BIG_ORDER_MIN) continue;
      if (x.status_text !== '已支付' && !String(x.status_text || '').includes('退款')) continue;
      let goods = [];
      try { goods = (typeof x.goods_list === 'string' ? JSON.parse(x.goods_list) : x.goods_list || []).map(g => ({ title: g.title, num: g.num, total: g.total })); } catch (e) { throw new Error('ORDER_GOODS_INVALID'); }
      big_orders.push({ pay_time: x.payTime, total: x.total, pay_type: x.payType, status: x.status_text, admin_order: x.admin_order !== '0', goods });
    }

    return {
      month: MONTH, start, end, time_type: 'pay_time', fetched_at: new Date().toISOString(),
      store: (d.store_list || []).map(s => s.name), total_count: d.list.length,
      header_totals: (d.total_list || []).map(t => ({ title: t.title, value: t.value })),
      list: d.list.map(x => ({
        classify_title: x.classify_title, title: x.title, key_list: x.key_list || [],
        type: x.type, one_price: x.one_price,
        sum_num: x.sum_num, sum_total: x.sum_total,
        discount_amount: x.discount_amount, refunded_total: x.refunded_total, refunded_num: x.refunded_num,
        give_num: x.give_num, real_num: x.real_num, real_total: x.real_total,
      })),
      report_days, ledger,
      ledger_summary: lg.first.statistics || null,
      big_orders,
      fetch_meta: { version: '0.4.0', method: 'page', sales: { complete: true, rows: d.list.length, pages: 1 },
        report: { complete: true, rows: report_days.length }, ledger: { complete: true, rows: ledger.length, pages: lg.pages },
        orders: { complete: true, rows: big_orders.length, scanned: orders.rows.length, pages: orders.pages } },
    };
  } catch (e) {
    return { error: 'FETCH_FAILED', month: MONTH, reason: e.message };
  } finally { ui.close(); }
}
