import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import path from "node:path";

const require = createRequire(import.meta.url);
const React = require("react");

const CLIENT_FILE = path.join(path.resolve(import.meta.dirname, ".."), "client.js");

let bundle = null;
globalThis.window = globalThis.window || {};
if (typeof globalThis.window.addEventListener !== "function") globalThis.window.addEventListener = () => {};
if (typeof globalThis.window.removeEventListener !== "function") globalThis.window.removeEventListener = () => {};
const prevLoader = globalThis.window.__ModuleLoader__;
globalThis.window.__ModuleLoader__ = { load: (b) => { bundle = b; } };
try {
	await import(pathToFileURL(CLIENT_FILE).href + "?t=" + Date.now());
} finally {
	if (prevLoader === undefined) delete globalThis.window.__ModuleLoader__;
	else globalThis.window.__ModuleLoader__ = prevLoader;
}
assert.ok(bundle && typeof bundle.factory === "function", "client.js 必须通过 window.__ModuleLoader__.load 交出 bundle");

const mod = bundle.factory((name) => require(name));

const ZH = {
	"update.badge": "可更新 {v}",
	"update.badgeTip": "发现新版本 {v}，点这里直接升级（不用打开「关于」页）",
	"update.badgeBusy": "升级中…",
	"update.badgeDone": "已升级到 {v}，重启 DSH 生效",
	"update.badgeFail": "升级失败，点开面板看「关于」",
	"update.badgeNoCap": "有新版本，但当前环境不能自动升级（源码目录或缺少 npm/pnpm）",
	"update.badgeTipDone": "升级包已装好，重启 DSH 后新版本才生效",
};
function fakeT(key, vars) {
	let s = key in ZH ? ZH[key] : key;
	if (vars) s = s.replace(/\{(\w+)\}/g, (m, name) => (name in vars ? String(vars[name]) : m));
	return s;
}

const internals = React.__SECRET_INTERNALS_DO_NOT_USE_OR_YOU_WILL_BE_FIRED;
const dispatcher = internals.ReactCurrentDispatcher;

function createRenderer(Component) {
	const store = new Map();
	let pending = [];
	let effects = [];
	function renderOne(Comp, props) {
		if (!store.has(Comp)) store.set(Comp, { cells: [] });
		const slot = store.get(Comp);
		let cursor = 0;
		const hooks = {
			useState(init) {
				const i = cursor++;
				if (!(i in slot.cells)) slot.cells[i] = typeof init === "function" ? init() : init;
				const set = (v) => { slot.cells[i] = typeof v === "function" ? v(slot.cells[i]) : v; };
				return [slot.cells[i], set];
			},
			useRef(init) {
				const i = cursor++;
				if (!(i in slot.cells)) slot.cells[i] = { current: init };
				return slot.cells[i];
			},
			useEffect(fn) { pending.push({ fn }); },
			useCallback(fn) { return fn; },
			useMemo(fn) { return fn(); },
			useId() { return "test-id"; },

			useSyncExternalStore() { return true; },
		};
		const prev = dispatcher.current;
		dispatcher.current = hooks;
		let out;
		try {
			out = Comp(props);
		} finally {
			dispatcher.current = prev;
		}
		return expand(out);
	}

	function expand(node) {
		if (node === null || node === undefined || typeof node !== "object") return node;
		if (Array.isArray(node)) return node.map(expand);
		if (typeof node.type === "function") return renderOne(node.type, node.props);
		if (node.props) return { ...node, props: { ...node.props, children: expand(node.props.children) } };
		return node;
	}
	function render(props) {
		pending = [];
		const tree = renderOne(Component, props);
		effects = effects.concat(pending);
		pending = [];
		return tree;
	}
	function runEffectsOnce() {
		const list = effects.slice();
		effects = [];
		return list.map((x) => x.fn());
	}
	return { render, runEffectsOnce };
}

const flush = () => new Promise((res) => setTimeout(res, 0));

function collectText(node, out) {
	out = out || [];
	if (node === null || node === undefined || node === false || node === true) return out;
	if (typeof node === "string" || typeof node === "number") { out.push(String(node)); return out; }
	if (Array.isArray(node)) { for (const n of node) collectText(n, out); return out; }
	if (typeof node === "object" && node.props) collectText(node.props.children, out);
	return out;
}

function findAll(node, pred, out) {
	out = out || [];
	if (node === null || node === undefined || typeof node !== "object") return out;
	if (Array.isArray(node)) { for (const n of node) findAll(n, pred, out); return out; }
	if (node.props && pred(node)) out.push(node);
	if (node.props) findAll(node.props.children, pred, out);
	return out;
}

const isFooter = (el) => el && el.props && el.props.className === "dsc-ver";

function loadOverlayComponent() {
	const regs = [];
	const ctxInjections = [];
	const slotInjections = [];
	const ctx = {
		locale: undefined,
		slots: {
			register: (spec, Comp) => { regs.push({ spec, Comp }); return () => {}; },
			inject: (name, fn) => { slotInjections.push({ name, fn }); },
			entries: () => [],
		},
		get: () => undefined,
		effect: (fn) => { fn(); },
		inject: (names, fn) => { ctxInjections.push({ names, fn }); },
	};
	mod.apply(ctx);
	for (const h of ctxInjections) { try { h.fn(); } catch (e) { } }
	for (const h of slotInjections) { try { h.fn(); } catch (e) { } }
	const reg = regs.find((x) => x.spec.id === "dsh-console-panel" && x.spec.name === "shell.overlay");
	assert.ok(reg && typeof reg.Comp === "function", "必须注册 id=dsh-console-panel 的 shell.overlay 组件");
	return reg.Comp;
}

function shiftClock(ms) {
	const real = Date.now;
	Date.now = () => real() + ms;
	return () => { Date.now = real; };
}

function fakeFetch(snapshot, cmdResult) {
	const calls = [];
	const fetchImpl = async (url, init) => {
		const method = (init && init.method) || "GET";
		let body = null;
		try { body = init && init.body ? JSON.parse(init.body) : null; } catch (e) { body = null; }
		calls.push({ url: String(url), method, body });
		if (String(url).indexOf("/state") !== -1) {
			return { ok: true, status: 200, url: "http://x/" + url, json: async () => snapshot };
		}
		return { ok: true, status: 200, url: "http://x/" + url, json: async () => ({ ok: true, result: cmdResult || {} }) };
	};
	return { calls, fetchImpl };
}

async function mountPanel(snapshot, cmdResult) {
	const Comp = loadOverlayComponent();
	const fake = fakeFetch(snapshot, cmdResult);
	const realFetch = globalThis.fetch;
	const savedSetInterval = globalThis.setInterval;
	const savedClearInterval = globalThis.clearInterval;
	globalThis.fetch = fake.fetchImpl;
	globalThis.setInterval = () => 1;
	globalThis.clearInterval = () => {};
	const restore = () => {
		globalThis.fetch = realFetch;
		globalThis.setInterval = savedSetInterval;
		globalThis.clearInterval = savedClearInterval;
	};
	const rr = createRenderer(Comp);
	rr.render({ t: fakeT });
	rr.runEffectsOnce();
	await flush();
	await flush();
	const tree = rr.render({ t: fakeT });
	return { tree, calls: fake.calls, renderer: rr, restore };
}

const baseState = (updateState) => ({
	ok: true,
	version: "0.6.8",
	phoneOnline: true,
	updateState,
});

const WITH_UPDATE = baseState({ ok: true, current: "0.6.8", latest: "0.6.9", updateAvailable: true, canUpdate: true, latestChecked: true, job: null });
const NO_UPDATE = baseState({ ok: true, current: "0.6.8", latest: "0.6.8", updateAvailable: false, canUpdate: true, latestChecked: true, job: null });
const RUNNING = baseState({ ok: true, current: "0.6.8", latest: "0.6.9", updateAvailable: true, canUpdate: true, job: { id: "j1", kind: "update", state: "running", phase: "download", to: "0.6.9" } });
const DONE = baseState({ ok: true, current: "0.6.8", latest: "0.6.9", updateAvailable: true, canUpdate: true, job: { id: "j1", kind: "update", state: "succeeded", to: "0.6.9" } });
const NO_CAP = baseState({ ok: true, current: "0.6.8", latest: "0.6.9", updateAvailable: true, canUpdate: false, job: null });

test("打开面板就自动查一次最新版（updateCheck force:false）", async () => {
	const restoreClock = shiftClock(120000);
	let m = null;
	try {
		m = await mountPanel(WITH_UPDATE);
		const posts = m.calls.filter((c) => c.method === "POST");
		assert.equal(posts.length, 1, "打开面板只许发一次 updateCheck：" + JSON.stringify(posts));
		assert.equal(posts[0].url.indexOf("/cmd") !== -1, true, "走 /cmd 通路");
		assert.equal(posts[0].body.op, "updateCheck");
		assert.equal(posts[0].body.payload.force, false, "force:false 走宿主 10 分钟 TTL，不额外打 npm");
	} finally {
		if (m) m.restore();
		restoreClock();
	}
});

test("有新版 ⇒ 右下角出现「可更新 0.6.9」且可点", async () => {
	const restoreClock = shiftClock(240000);
	let m = null;
	try {
		m = await mountPanel(WITH_UPDATE);
		const footers = findAll(m.tree, isFooter);
		assert.equal(footers.length, 1, "右下角必须恰好一个版本条");
		const texts = collectText(footers[0]);
		assert.equal(texts.join(""), "可更新 0.6.9", "有新版时版本条显示「可更新 + 版号」：" + JSON.stringify(texts));
		const span = findAll(footers[0], (el) => el.type === "span")[0];
		assert.equal(span.props.role, "button", "有新版必须可点");
		assert.equal(typeof span.props.onClick, "function");
		assert.equal(span.props.style.cursor, "pointer");
	} finally {
		if (m) m.restore();
		restoreClock();
	}
});

test("点右下角「可更新」⇒ 直接发 updateStart(mode:update)", async () => {
	const restoreClock = shiftClock(360000);
	let m = null;
	try {
		m = await mountPanel(WITH_UPDATE);
		const span = findAll(m.tree, (el) => el.type === "span" && el.props.role === "button")[0];
		assert.ok(span && typeof span.props.onClick === "function", "必须先渲染出可点的版本条");
		await span.props.onClick();
		await flush();
		const starts = m.calls.filter((c) => c.method === "POST" && c.body && c.body.op === "updateStart");
		assert.equal(starts.length, 1, "点击必须发一次 updateStart：" + JSON.stringify(m.calls));
		assert.equal(starts[0].body.payload.mode, "update");
	} finally {
		if (m) m.restore();
		restoreClock();
	}
});

test("无新版 ⇒ 只显示 v0.6.8，不可点", async () => {
	const restoreClock = shiftClock(480000);
	let m = null;
	try {
		m = await mountPanel(NO_UPDATE);
		const footers = findAll(m.tree, isFooter);
		assert.equal(footers.length, 1);
		assert.equal(collectText(footers[0]).join(""), "v0.6.8", "无新版就是一行纯版号");
		const span = findAll(footers[0], (el) => el.type === "span")[0];
		assert.equal(span.props.role, undefined, "无新版不能当按钮");
		assert.equal(span.props.onClick, undefined);
		assert.equal(span.props.style.cursor, "default");
	} finally {
		if (m) m.restore();
		restoreClock();
	}
});

test("升级进行中 ⇒ 显示「升级中…」且不可重复点", async () => {
	const restoreClock = shiftClock(600000);
	let m = null;
	try {
		m = await mountPanel(RUNNING);
		const footers = findAll(m.tree, isFooter);
		assert.equal(collectText(footers[0]).join(""), "升级中…");
		const span = findAll(footers[0], (el) => el.type === "span")[0];
		assert.equal(span.props.onClick, undefined, "升级中不能再点，避免并发任务");
	} finally {
		if (m) m.restore();
		restoreClock();
	}
});

test("升级完成 ⇒ 显示「已升级到 0.6.9，重启 DSH 生效」且不可再点", async () => {
	const restoreClock = shiftClock(720000);
	let m = null;
	try {
		m = await mountPanel(DONE);
		const footers = findAll(m.tree, isFooter);
		const text = collectText(footers[0]).join("");
		assert.equal(text.indexOf("已升级到 0.6.9") === 0, true, "完成态文案：" + text);
		assert.equal(text.indexOf("重启") !== -1, true, "必须提示重启 DSH 才生效");
		const span = findAll(footers[0], (el) => el.type === "span")[0];
		assert.equal(span.props.onClick, undefined);
	} finally {
		if (m) m.restore();
		restoreClock();
	}
});

test("环境不支持自升级（canUpdate=false）⇒ 显示「可更新」但不给点", async () => {
	const restoreClock = shiftClock(840000);
	let m = null;
	try {
		m = await mountPanel(NO_CAP);
		const footers = findAll(m.tree, isFooter);
		assert.equal(collectText(footers[0]).join(""), "可更新 0.6.9", "文案照旧提示有新版");
		const span = findAll(footers[0], (el) => el.type === "span")[0];
		assert.equal(span.props.onClick, undefined, "源码目录 / 缺 npm 时不能给点");
		assert.equal(span.props.style.cursor, "default");
		assert.equal(span.props.title.indexOf("不能自动升级") !== -1, true, "要说明为什么不能点：" + span.props.title);
	} finally {
		if (m) m.restore();
		restoreClock();
	}
});

test("拿不到面板快照（state 为空）⇒ 右下角不渲染，也不抛错", async () => {
	const restoreClock = shiftClock(960000);
	let m = null;
	try {
		m = await mountPanel({ ok: true, phoneOnline: false, updateState: null });
		assert.equal(findAll(m.tree, isFooter).length, 0, "没有版本号也没有新版时不留空占位");
	} finally {
		if (m) m.restore();
		restoreClock();
	}
});

test("60 秒内重复打开面板不重复查更新（模块级节流）", async () => {
	const restoreClock = shiftClock(1080000);
	let first = null;
	let second = null;
	try {
		first = await mountPanel(WITH_UPDATE);
		assert.equal(first.calls.filter((c) => c.method === "POST").length, 1);

		second = await mountPanel(WITH_UPDATE);
		assert.equal(second.calls.filter((c) => c.method === "POST").length, 0, "节流窗口内不许再打宿主：" + JSON.stringify(second.calls));
	} finally {
		if (first) first.restore();
		if (second) second.restore();
		restoreClock();
	}
});
