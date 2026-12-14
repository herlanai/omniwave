const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
test("page two renders episode 61 and keeps absolute playlist index", async () => {
  const view = {},
    elements = {};
  const ctx = vm.createContext({
    document: {
      documentElement: {},
      querySelector: (s) => (s === "#view" ? view : (elements[s] ??= {})),
      querySelectorAll: () => [],
    },
    setTimeout,
    clearTimeout,
    setInterval: () => {},
    fetch: async () => ({ ok: true, json: async () => null }),
  });
  for (const file of [
    "icons",
    "captions",
    "locale",
    "asr",
    "learning",
    "playback",
    "library",
    "app",
    "study",
  ])
    vm.runInContext(fs.readFileSync("web/" + file + ".js", "utf8"), ctx);
  await new Promise((resolve) => setImmediate(resolve));
  assert.match(view.innerHTML, /The Daily/);
  vm.runInContext(
    `go("feed",{Title:"test",URL:"feed",Episodes:Array.from({length:61},(_,i)=>({Title:"Test-"+(i+1),URL:"url"+i}))})`,
    ctx,
  );
  assert.match(view.innerHTML, /Test-60/);
  assert.doesNotMatch(view.innerHTML, /Test-61/);
  await vm.runInContext('act("page","60")', ctx);
  assert.match(view.innerHTML, /data-a="play" data-n="60"[^>]*>.*Test-61/);
});

test("import list deduplicates channel URLs and ignores credentials", () => {
  const ctx = vm.createContext({ URL });
  vm.runInContext(fs.readFileSync("web/playback.js", "utf8"), ctx);
  const items = ctx.parseList(
    "channel,url,title\nx,https://www.youtube.com/@test,Name\ny,https://www.youtube.com/@test,Name\nz,https://a:b@example.com/,Secret",
  );
  assert.equal(items.length, 1);
  assert.equal(items[0].title, "Name");
  assert.equal(
    ctx.parseList(
      '{"subscriptions":[{"url":"https://www.youtube.com/@test","name":"Name"}]}',
    )[0].url,
    items[0].url,
  );
  assert.match(
    ctx.outlineXML([{ Title: 'x"y', URL: "https://example.com/?x=1&y=2" }]),
    /x&#34;y.*x=1&#38;y=2/,
  );
});
test("playing next doesn't move the current selection or keep duplicates", () => {
  const ctx = vm.createContext({ toast: () => {} });
  vm.runInContext(
    fs.readFileSync("web/playback.js", "utf8") +
      ';let items=[{URL:"1"},{URL:"2"},{URL:"3"}],current=items[0],queue=items.slice();playerActions.enqueue(2)',
    ctx,
  );
  assert.equal(vm.runInContext('queue.map(e=>e.URL).join(",")', ctx), "1,3,2");
});
