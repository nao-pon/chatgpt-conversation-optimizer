const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");
const marked = require("../vendor/marked.min.js");

function loadRichMarkup() {
  return loadRichMarkupContext().CGORichMarkup;
}

function loadRichMarkupContext() {
  const context = vm.createContext({ console });
  context.globalThis = context;
  for (const name of ["rich-expressions.js", "rich-visuals.js", "rich-markup.js"]) {
    const filePath = path.join(__dirname, "..", name);
    vm.runInContext(fs.readFileSync(filePath, "utf8"), context, { filename: filePath });
  }
  return context;
}

test("renders aliased radio controls and recomputes the derived choice", () => {
  const { CGORichMarkup: rich, CGORichExpressions: expressions } = loadRichMarkupContext();
  const source = [
    '{@body const [l1,setL1]=DIL.useState("on")}',
    '{@body const [l2,setL2]=DIL.useState("off")}',
    '{@body const status=l1===l2?l1.toUpperCase():"MIXED"}',
    '<card>{#each [{v:l1,set:setL1},{v:l2,set:setL2}] as slot}',
    '<icon name={slot.v==="on"?"lock":"lock-open"} color={slot.v==="on"?"success":"secondary"}/>',
    '<radio-group value={slot.v} onChange={slot.set}><radio value="on">On</radio><radio value="off">Off</radio></radio-group>',
    '{/each}<title color={status==="ON"?"success":"warning"}>{status}</title>',
    '<text>{({ON:"Both on",OFF:"Both off",MIXED:"Mixed"})[status]}</text></card>',
  ].join("\n");
  for (const input of [source, rich.normalizeChatgptUiArtifacts(source)]) {
    const { blocks: [block] } = rich.extractBlocks(input);
    const html = rich.renderBlock(block.ast, (value) => marked.parseInline(value.trim()), { context: block.context });
    assert.equal((html.match(/type="radio"[^"]* /g) || []).length, 4);
    assert.match(html, /data-cgo-rich-model-input="l1" checked/);
    assert.match(html, /data-cgo-rich-model-input="l2" checked/);
    assert.match(html, /data-icon="lock"[^>]*data-cgo-rich-expression=/);
    assert.match(html, /cgo-rich-title cgo-rich-color-warning[^>]*data-cgo-rich-color-expression=/);
    assert.match(html, />Mixed<\/span>/);
    const values = { l1: "on", l2: "on" };
    expressions.updateDerived(values, Object.entries(block.context.derived));
    assert.equal(values.status, "ON");
  }
});

test("renders indexed numeric fields and evaluates their difference and copy text", () => {
  const { CGORichMarkup: rich, CGORichExpressions: expressions } = loadRichMarkupContext();
  const difference = "(Number(values[0][0])-Number(values[1][0])).toLocaleString()";
  const copy = String.raw`"Readings\n"+rows.map((label,i)=>label+": "+(values[i][0]||"unset")).join("\n")`;
  const source = [
    '{@body const rows=["A","B"]}',
    '{@body const [values,setValues]=DIL.useState(Array.from({length:2},()=>[""," "]))}',
    '<card><table>{#each rows as row,i}<table-row><table-cell width="37%">{row}</table-cell>',
    '{#each [0,1] as j}<table-cell><input value={values[i][j]} inputType="number"/></table-cell>{/each}</table-row>{/each}</table>',
    `{#if values[0][0]!==""&&values[1][0]!==""}<title>{${difference}} B</title>{/if}`,
    `<button onClick={()=>GenUI.copy(${copy})}>Copy</button></card>`,
  ].join("\n");
  const { blocks: [block] } = rich.extractBlocks(source);
  const html = rich.renderBlock(block.ast, (value) => marked.parseInline(value.trim()), { context: block.context });
  assert.match(html, /<td style="width:37%">/);
  for (const path of ["0,0", "0,1", "1,0", "1,1"]) {
    assert.match(html, new RegExp(`<input type="number"[^>]+data-cgo-rich-model-path="${path}"`));
  }
  assert.match(html, /data-cgo-rich-expression="[^"]+" hidden>/);
  assert.match(html, /<button[^>]+data-cgo-rich-model-copy=/);
  const values = { rows: ["A", "B"], values: [["4000", ""], ["1250", ""]] };
  assert.equal(expressions.evaluate(expressions.parse(difference), values), (2750).toLocaleString());
  assert.equal(expressions.evaluate(expressions.parse(copy), values), "Readings\nA: 4000\nB: 1250");
});

function loadSafeSvg() {
  const context = vm.createContext({ console });
  context.globalThis = context;
  const filePath = path.join(__dirname, "..", "safe-svg.js");
  vm.runInContext(fs.readFileSync(filePath, "utf8"), context, { filename: filePath });
  return context.CGOSafeSvg;
}

test("expands bounded index ranges and folds conditions inside SVG waveforms", () => {
  const rich = loadRichMarkup();
  const safeSvg = loadSafeSvg();
  const source = [
    '<card>{#each [0,1,2,3,4,5,6] as pattern}',
    '<svg viewBox="0 0 320 37">',
    '{#each Array.from({length:200},(_,i)=>i) as i}',
    '{#if pattern===0||(pattern===2&&i<12)||(pattern===3&&i%50<25)||(pattern===4&&i<75&&i%25<10)||(pattern===5&&i<10)||(pattern===6&&i<50&&i%25<10)}',
    '<rect x={i*1.6} y="3" width="1.7" height="20" fill="#3b82f6"/>',
    '{:else}<rect x={i*1.6} y="23" width="1.7" height="2" fill="#64748b"/>{/if}',
    '{/each}</svg>{/each}</card>',
  ].join("\n");
  const { blocks: [block] } = rich.extractBlocks(source);
  const waveforms = block.ast.children.filter((node) => node.type === "svg");
  assert.equal(waveforms.length, 7);
  const expected = [200, 0, 12, 100, 30, 10, 20];
  for (let i = 0; i < waveforms.length; i += 1) {
    const { markup } = waveforms[i];
    assert.equal((markup.match(/<rect /g) || []).length, 200);
    assert.equal((markup.match(/ y="3"/g) || []).length, expected[i]);
    assert.equal(safeSvg.hasUnresolvedTemplateSyntax(markup), false);
  }
  const { blocks: [large] } = rich.extractBlocks(source.replace("length:200", "length:1000"));
  assert.match(large.ast.children.find((node) => node.type === "svg").markup, /Array\.from/);
});

test("preserves static AppBlock layout and keeps unrecognized embedded code opaque", () => {
  const rich = loadRichMarkup();
  const source = [
    '{@body const [ledMode,setLedMode]=DIL.useState("locked")}',
    '<card><AppBlock title="LED test" app_block_id="unknown-preview" bind={{ledMode}}>',
    '<div style="position:relative;width:210px;background:#262b30;background-image:url(ignored)">Panel',
    '<div id="led" style="position:absolute;top:54px;background:#58aaff" onclick="ignored">LED</div>',
    '<img src="ignored.png"/><script>',
    'var sample = "</AppBlock><card>scriptMarker</card>";',
    '{@body const [ledMode,setLedMode]=DIL.useState("unknown")}',
    '</script></div></AppBlock>',
    '<radio-group value={ledMode} onChange={setLedMode}>',
    '<radio value="locked">On</radio><radio value="unlocked">Off</radio></radio-group></card>',
  ].join("\n");
  for (const input of [source, rich.normalizeChatgptUiArtifacts(source)]) {
    const { blocks } = rich.extractBlocks(input);
    assert.equal(blocks.length, 1);
    const [block] = blocks;
    assert.match(block.markup, /scriptMarker/);
    const html = rich.renderBlock(block.ast, (value) => marked.parseInline(value.trim()), { context: block.context });
    assert.match(html, /class="cgo-rich-app-preview" role="group" aria-label="LED test"/);
    assert.match(html, /style="position:relative;width:210px;background:#262b30">Panel/);
    assert.match(html, /style="position:absolute;top:54px;background:#58aaff">LED/);
    assert.match(html, /data-cgo-rich-model-input="ledMode" checked/);
    assert.doesNotMatch(html, /data-cgo-app-indicator|<script|scriptMarker|\sonclick=|background-image|<img|\sid="led"/i);
  }
});

test("derives AppBlock indicators from bindings, colors and timing without relying on IDs or mode names", () => {
  const { CGORichMarkup: rich, CGORichExpressions: expressions } = loadRichMarkupContext();
  const source = [
    '{@body const [traffic,setTraffic]=DIL.useState("pulse")}',
    '<card><AppBlock bind={{traffic}} title="Traffic preview">',
    '<div id="lamp" style="width:18px;height:18px;background:#111111"></div><script>',
    'const lamp = document.getElementById("lamp");',
    'const boot = performance.now();',
    'let selection = "pulse", since = boot;',
    'globalThis.__effect?.(()=>{ selection=globalThis.__bindings?.traffic??"pulse"; since=performance.now(); });',
    'function redraw(timestamp) {',
    'const elapsed=timestamp-since, cycle=elapsed%1000;',
    'const active=selection==="steady"||(selection==="pulse"&&cycle<620&&cycle%300<40)||(selection==="flash"&&elapsed<120);',
    'lamp.style.backgroundColor=active?"#00ff80":"#102020";',
    'lamp.style.boxShadow=active?"0 0 4px #00ff80":"none";',
    'requestAnimationFrame(redraw);',
    '}',
    'requestAnimationFrame(redraw);',
    '</script></AppBlock></card>',
  ].join("\n");
  const render = (source) => {
    const { blocks: [block] } = rich.extractBlocks(source);
    return rich.renderBlock(block.ast, (value) => marked.parseInline(value.trim()), { context: block.context });
  };
  const html = render(rich.normalizeChatgptUiArtifacts(source));
  const data = html.match(/data-cgo-app-indicator="([^"]+)"/)?.[1];
  assert.ok(data);
  const { state, rule } = JSON.parse(data.replaceAll("&quot;", '"').replaceAll("&amp;", "&"));
  assert.equal(state, "traffic");
  assert.match(html, /data-cgo-indicator-on style="width:18px;height:18px;--cgo-indicator-on:#00ff80;--cgo-indicator-off:#102020/);
  assert.doesNotMatch(html, /<script|requestAnimationFrame|document\.getElementById/);

  const result = (state, elapsed) => {
    const { on, wait } = expressions.readIndicator(rule, state, elapsed);
    return [on, wait];
  };
  assert.deepEqual(result("steady", 600), [true, Infinity]);
  assert.deepEqual(result("off", 600), [false, Infinity]);
  assert.deepEqual(result("pulse", 20), [true, 20]);
  assert.deepEqual(result("pulse", 50), [false, 250]);
  assert.deepEqual(result("pulse", 610), [true, 10]);
  assert.deepEqual(result("pulse", 620), [false, 380]);
  assert.deepEqual(result("pulse", 1000), [true, 40]);
  assert.deepEqual(result("flash", 100), [true, 20]);
  assert.deepEqual(result("flash", 120), [false, Infinity]);
  assert.doesNotMatch(render(source.replace("requestAnimationFrame(redraw);", "console.log('extra'); requestAnimationFrame(redraw);")), /data-cgo-app-indicator/);
  assert.doesNotMatch(render(source.replace("#00ff80", "url(ignored)")), /data-cgo-app-indicator|url\(ignored\)/);
});

const SAMPLE = `実装できました！

<box border radius="lg" padding={3} gap={2}>
<row align="center" gap={3}>
<icon name="file-archive" size="2xl" color="secondary"/>
<box flex="1" gap={1}>
**v0.2a17q 完全ソースZIP**
<text color="secondary" size="xs">Gateway・Tag・日本語README・テスト一式</text>
[ダウンロード](https://example.com/file.zip)
</box>
</row>
<divider color="subtle"/>
<row align="center" justify="between">
<text color="secondary" size="sm">ホスト回帰テスト</text>
<text color="success" weight="medium"><icon name="check-circle" inline/> 149件成功・2件スキップ</text>
</row>
</box>

## 変更した内容`;

test("extracts a balanced rich response block while preserving surrounding Markdown", () => {
  const rich = loadRichMarkup();
  const result = rich.extractBlocks(SAMPLE);

  assert.equal(result.blocks.length, 1);
  assert.match(result.source, /実装できました！/);
  assert.match(result.source, /CGORICHBLOCK0/);
  assert.match(result.source, /## 変更した内容/);
  assert.equal(result.blocks[0].ast.tag, "box");
});

test("renders supported layout attributes and resolves named icons locally", () => {
  const rich = loadRichMarkup();
  const result = rich.extractBlocks(SAMPLE);
  const html = rich.renderBlock(result.blocks[0].ast, (value, options) => {
    const text = String(value).trim();
    return options.inline ? text : `<p>${text}</p>`;
  });

  assert.match(html, /cgo-rich-has-border/);
  assert.equal((html.match(/cgo-rich-has-border/g) || []).length, 1);
  assert.match(html, /cgo-rich-radius-lg/);
  assert.match(html, /cgo-rich-padding-3/);
  assert.match(html, /cgo-rich-justify-between/);
  assert.match(html, /cgo-rich-color-success/);
  assert.match(html, /data-icon="file-archive"/);
  assert.match(html, /data-icon="check-circle"/);
  assert.match(html, /<svg viewBox="0 0 24 24"/);
});

test("does not interpret rich tags inside fenced code", () => {
  const rich = loadRichMarkup();
  const source = "```text\n<box border>literal</box>\n```";
  const result = rich.extractBlocks(source);

  assert.equal(result.blocks.length, 0);
  assert.equal(result.source, source);
});

test("leaves malformed blocks untouched", () => {
  const rich = loadRichMarkup();
  const source = "before\n<box border><row>broken</box>\nafter";
  const result = rich.extractBlocks(source);

  assert.equal(result.blocks.length, 0);
  assert.equal(result.source, source);
});

test("ignores untrusted icon attributes and falls back to a static glyph", () => {
  const rich = loadRichMarkup();
  const source = '<box><icon name="not-real" onload="alert(1)"/></box>';
  const result = rich.extractBlocks(source);
  const html = rich.renderBlock(result.blocks[0].ast, (value) => value);

  assert.match(html, /data-icon="file"/);
  assert.doesNotMatch(html, /onload|alert\(1\)/);
});

test("renders title and badge components inside a rich card", () => {
  const rich = loadRichMarkup();
  const source = `<box border radius="lg" padding={3} gap={2}>
<title size="md">3ボタン式（STOPがNC）の対応案</title>
<row align="center" justify="between">
<box><text weight="semibold">OPEN</text><badge color="secondary">NO</badge></box>
<text color="secondary">フォトカプラ</text>
</row>
</box>`;
  const result = rich.extractBlocks(source);
  const html = rich.renderBlock(result.blocks[0].ast, (value) => String(value).trim());

  assert.match(html, /cgo-rich-title/);
  assert.match(html, /cgo-rich-text-size-md/);
  assert.match(html, /cgo-rich-badge cgo-rich-color-secondary/);
  assert.match(html, />NO<\/span>/);
});

test("expands safe body collections and pre-renders interactive radio table values", () => {
  const rich = loadRichMarkup();
  const source = `{@body const [mode,setMode] = DIL.useState("3no")}
{@body const modes = [{value:"1no",label:"1ボタン式（NO）"},{value:"3no",label:"3ボタン式（すべてNO）"},{value:"3nc",label:"3ボタン式（STOPのみNC）"},{value:"custom",label:"機種専用設定"}]}
<box border radius="lg" padding={3} gap={2}>
<title>ゲート操作インターフェース</title>
<radio-group direction="col" value={mode} onChange={setMode}>
{#each modes as m}
<radio value={m.value}>{m.label}</radio>
{/each}
</radio-group>
<divider color="subtle"/>
<table>
<table-row><table-cell>OPEN</table-cell><table-cell>{mode === "1no" ? "共通ボタン" : mode === "custom" ? "機種別" : "NOパルス"}</table-cell></table-row>
<table-row><table-cell>STOP</table-cell><table-cell>{mode === "1no" ? "共通ボタン" : mode === "3nc" ? "NC開放" : mode === "custom" ? "機種別" : "NOパルス"}</table-cell></table-row>
</table>
<caption>将来のWeb UI構想です。</caption>
</box>`;
  const result = rich.extractBlocks(source);
  const block = result.blocks[0];
  const html = rich.renderBlock(
    block.ast,
    (value) => String(value).trim(),
    { context: block.context }
  );

  assert.equal(result.blocks.length, 1);
  assert.doesNotMatch(result.source, /\{@body|const modes/);
  assert.equal((html.match(/class="cgo-rich-radio"/g) || []).length, 4);
  assert.match(html, /value="3no"[^>]* checked/);
  assert.match(html, /class="cgo-rich-table"/);
  assert.match(html, /data-cgo-rich-state="mode"/);
  assert.match(html, /data-cgo-rich-value="3no">NOパルス<\/span>/);
  assert.match(html, /cgo-rich-caption/);
  assert.doesNotMatch(html, /\{#each|\{mode ===/);
});

test("renders a card with literal radio options and a labeled numeric slider in both rendering paths", () => {
  const rich = loadRichMarkup();
  const source = `<card gap={3}>
<title size="lg">電気錠制御設定</title>
<caption>設定画面のイメージ</caption>
{@body const [mode,setMode] = DIL.useState("aut")}
{@body const [seconds,setSeconds] = DIL.useState(5)}
<radio-group direction="col" value={mode} onChange={setMode}>
<radio value="jema">JEM-A</radio><radio value="aut">通電時解錠</radio><radio value="aur">通電時施錠</radio>
</radio-group>
<divider/>
<row><label>一時解錠時間</label><spacer/>**{seconds}秒**</row>
<slider min={1} max={30} step={1} value={seconds} onChange={setSeconds}/>
<box background="surface-secondary" radius="md" padding={3} gap={1}>
<caption>制御方式</caption>
**{mode==="jema"?"パルス制御":mode==="aut"?"通電時解錠":"通電時施錠"}**
<caption>状態監視：{mode==="jema"?"MONITOR":"施解錠接点"}</caption>
</box>
</card>`;

  for (const input of [source, rich.normalizeChatgptUiArtifacts(source)]) {
    const { blocks } = rich.extractBlocks(input);
    assert.equal(blocks.length, 1);
    assert.equal(blocks[0].ast.tag, "card");
    const html = rich.renderBlock(blocks[0].ast, (value, { inline }) => (
      inline ? marked.parseInline(value.trim()) : marked.parse(value.trim())
    ), { context: blocks[0].context });

    assert.match(html, /class="cgo-rich-card [^"]*cgo-rich-gap-3/);
    const label = html.match(/<label class="cgo-rich-label" for="([^"]+)">一時解錠時間<\/label>/);
    const slider = html.match(/<input type="range"[^>]+min="1" max="30" step="1" value="5" id="([^"]+)" data-cgo-rich-state-input="seconds"[^>]*>/);
    assert.ok(label && slider);
    assert.equal(label[1], slider[1]);
    assert.match(html, /<strong><span data-cgo-rich-state-text="seconds">5<\/span>秒<\/strong>/);
    assert.match(html, /<strong><span[^>]*data-cgo-rich-value="aut">通電時解錠<\/span>/);
    assert.match(html, /状態監視：<span[^>]*data-cgo-rich-value="aut">施解錠接点<\/span>/);
    assert.match(html, /data-cgo-rich-value="jema" hidden>MONITOR<\/span>/);
    assert.match(html, /data-cgo-rich-value="aur" hidden>通電時施錠<\/span>/);
    assert.doesNotMatch(html, /\{@body|onChange|\{mode|\{seconds/);
  }
});

test("keeps card state local and interpolates text outside literal Markdown code only", () => {
  const rich = loadRichMarkup();
  const first = '<card>{@body const [seconds,setSeconds] = DIL.useState(5)}<caption>{seconds} `{seconds}`</caption></card>';
  const second = '<card>{@body const [seconds,setSeconds] = DIL.useState(20)}<caption>{seconds}</caption></card>';
  const source = `\`\`${first}\`\`\n\n${first}\n\n${second}\n\n<card>{seconds}</card>`;
  const extracted = rich.extractBlocks(source);
  assert.equal(extracted.blocks.length, 3);
  assert.ok(extracted.source.includes(first));
  const html = extracted.blocks.map((block) => rich.renderBlock(
    block.ast,
    (value, { inline }) => inline ? marked.parseInline(value.trim()) : marked.parse(value.trim()),
    { context: block.context }
  ));
  assert.match(html[0], /data-cgo-rich-state-text="seconds">5<\/span> <code>\{seconds\}<\/code>/);
  assert.match(html[1], /data-cgo-rich-state-text="seconds">20<\/span>/);
  assert.match(html[2], /\{seconds\}/);
});

test("renders inline each lists, status icons, and percentage-width bars in a card", () => {
  const rich = loadRichMarkup();
  const source = `<card gap={3}>
<row align="center">**Stage 6B**<spacer/><title size="xl">14 / 17</title></row>
<row gap={0}>
<box height={8} radius="sm" background="#16a34a" width="82.35%"/>
<box height={8} radius="sm" background="#d97706" width="17.65%"/>
</row>
<grid columns={2}>
<grid-item><caption>合格</caption><title>14項目</title></grid-item>
<grid-item><caption>再試験・未確認</caption><title>3項目</title></grid-item>
</grid>
<divider/>
{#each ["相互認証", '暗号化通信', "電源断からの復旧",] as t}
<row align="center"><icon name="check-circle-filled" color="success"/><text size="sm">{t}</text></row>
{/each}
<divider/>
{#each ["再試験", "接続確認"] as t}
<row align="center"><icon name="clock" color="warning"/><text size="sm">{t}</text></row>
{/each}
</card>`;

  for (const input of [source, rich.normalizeChatgptUiArtifacts(source)]) {
    const { blocks } = rich.extractBlocks(input);
    assert.equal(blocks.length, 1);
    const { ast, context } = blocks[0];
    const html = rich.renderBlock(ast, (value, { inline }) => (
      inline ? marked.parseInline(value.trim()) : marked.parse(value.trim())
    ), { context });

    assert.match(html, /style="width:82\.35%;height:8px;background-color:#16a34a"/);
    assert.match(html, /style="width:17\.65%;height:8px;background-color:#d97706"/);
    assert.match(html, /cgo-rich-grid-columns-2/);
    assert.equal((html.match(/data-icon="check-circle-filled"/g) || []).length, 3);
    assert.equal((html.match(/data-icon="clock"/g) || []).length, 2);
    const labels = [...html.matchAll(/class="cgo-rich-text cgo-rich-text-size-sm">([^<]+)</g)];
    assert.deepEqual(labels.map(([, label]) => label), ["相互認証", "暗号化通信", "電源断からの復旧", "再試験", "接続確認"]);
    assert.doesNotMatch(html, /\{[#/]each|\{t\}/);
  }
});

test("keeps each array values literal and accepts only validated box styles", () => {
  const rich = loadRichMarkup();
  const source = `<card>
{@body const labels = ["</card>", "[**text**]", "{label}"]}
{#each labels as label}
<text>{label}</text>
{/each}
{#each ["</card>", "{/each}", "[a](https://example.test)"] as value}
<text>{value}</text>
{/each}
{#each [] as unused}<title>Empty</title>{/each}
<box height={-1} width="1px;display:none" background="url(https://example.test)"/>
</card>`;
  const { blocks } = rich.extractBlocks(rich.normalizeChatgptUiArtifacts(source));
  assert.equal(blocks.length, 1);
  const { ast, context } = blocks[0];
  const html = rich.renderBlock(ast, (value) => marked.parseInline(value.trim()), { context });

  assert.equal((html.match(/&#60;&#47;card&#62;/g) || []).length, 2);
  assert.match(html, /&#91;&#42;&#42;text&#42;&#42;&#93;/);
  assert.match(html, /&#123;label&#125;/);
  assert.match(html, /&#123;&#47;each&#125;/);
  assert.doesNotMatch(html, /<a |<strong>|Empty|style=|url\(/);
});

test("renders indexed checklist bindings, progress, and a structured copy action", () => {
  const rich = loadRichMarkup();
  const source = [
    '{@body const tests=["ビルド","BLE専用モード","再接続"]}',
    '{@body const [checks,setChecks]=DIL.useState(tests.map(()=>false))}',
    '<card gap={2}>',
    '<title size="lg" tabularNums={true}>{checks.filter(Boolean).length}/{tests.length}</title>',
    '<box height={6} radius="full" background="surface-tertiary">',
    '<box height={6} radius="full" background="#16a34a" width={`${checks.filter(Boolean).length/tests.length*100}%`}/>',
    '</box>',
    '{#each tests as t,i}',
    '<checkbox checked={checks[i]} onChange={v=>setChecks(old=>old.map((x,j)=>i===j?v:x))}>{t}</checkbox>',
    '{/each}',
    '<button variant="outline" block={true} onClick={()=>GenUI.copy("実機検証\\n"+tests.map((t,i)=>(checks[i]?"[PASS] ":"[未確認] ")+t).join("\\n"))}>検証結果をコピー</button>',
    '<button onClick={()=>GenUI.issueNewTurn("test")}>対象外の操作</button>',
    '</card>',
  ].join("\n");

  const aliasSource = source
    .replace('<card gap={2}>', '{@body const count=checks.filter(Boolean).length}\n<card gap={2}>')
    .replace('{checks.filter(Boolean).length}/{tests.length}', '{count}/{tests.length}')
    .replace('${checks.filter(Boolean).length/tests.length*100}', '${count/tests.length*100}');
  for (const input of [source, rich.normalizeChatgptUiArtifacts(source), aliasSource]) {
    const { blocks } = rich.extractBlocks(input);
    assert.equal(blocks.length, 1);
    const { ast, context } = blocks[0];
    const html = rich.renderBlock(ast, (value, { inline }) => (
      inline ? marked.parseInline(value.trim()) : marked.parse(value.trim())
    ), { context });

    assert.match(html, /cgo-rich-tabular-nums"><span data-cgo-rich-checklist-count="checks">0<\/span>\/3/);
    assert.match(html, /style="width:0%;height:6px;background-color:#16a34a" data-cgo-rich-checklist-progress="checks" data-cgo-rich-checklist-total="3"/);
    const indices = [...html.matchAll(/data-cgo-rich-checklist-input="checks" data-cgo-rich-checklist-index="(\d+)"/g)];
    assert.deepEqual(indices.map(([, index]) => index), ["0", "1", "2"]);
    const copy = html.match(/data-cgo-rich-checklist-copy="([^"]+)">検証結果をコピー/);
    assert.ok(copy);
    assert.deepEqual(JSON.parse(copy[1].replace(/&quot;/g, '"')), {
      state: "checks",
      items: ["ビルド", "BLE専用モード", "再接続"],
      heading: "実機検証\n",
      checked: "[PASS] ",
      unchecked: "[未確認] ",
      separator: "\n",
    });
    assert.match(html, /<span>対象外の操作<\/span>/);
    assert.doesNotMatch(html, /\{#each|checks\[i\]|onChange|onClick|GenUI\./i);
  }
});

test("renders the controls and initial values of the attached nine-sample collection", () => {
  const rich = loadRichMarkup();
  const safeSvg = loadSafeSvg();
  const source = fs.readFileSync(path.join(__dirname, "fixtures", "rich-markup-samples.md"), "utf8").replace(/\r\n/g, "\n");

  for (const input of [source, rich.normalizeChatgptUiArtifacts(source)]) {
    const extracted = rich.extractBlocks(input);
    assert.equal(extracted.blocks.filter(({ ast }) => ast.tag === "card").length, 8);
    assert.equal((extracted.source.match(/^## Sample \d\d/gm) || []).length, 9);
    assert.match(extracted.source, /```cpp\nconstexpr int LED_PIN = 10;/);

    const render = (block) => rich.renderBlock(block.ast, (value, { inline }) => (
      inline ? marked.parseInline(value.trim()) : marked.parse(value.trim())
    ), { context: block.context });
    const cards = extracted.blocks.filter(({ ast }) => ast.tag === "card");
    const layout = render(cards[0]);
    assert.match(layout, /cgo-rich-align-center cgo-rich-justify-center" style="width:48px;height:48px"/);
    assert.match(layout, /data-icon="cpu"/);
    assert.match(layout, /data-icon="wifi"/);
    assert.match(layout, /data-icon="bluetooth"/);
    assert.match(layout, /cgo-rich-text-size-2xl/);

    const controls = render(cards[1]);
    assert.equal((controls.match(/data-cgo-rich-model-actions=/g) || []).length, 3);
    assert.match(controls, /<fieldset class="cgo-rich-segments"/);
    assert.equal((controls.match(/cgo-rich-conditional"[^>]+ hidden>/g) || []).length, 3);

    const calculator = render(cards[2]);
    assert.match(calculator, /<datalist[^>]*><option value="3">3 V<\/option>/);
    assert.match(calculator, /<math class="cgo-rich-math" display="block">/);
    assert.match(calculator, /data-cgo-rich-expression="[^"]+">6\.00<\/span> W/);
    assert.match(calculator, /data-cgo-rich-svg-bindings="/);

    const form = render(cards[3]);
    assert.match(form, /data-cgo-rich-model-input="date"/);
    assert.match(form, /data-cgo-rich-model-input="memo"/);
    assert.match(form, /data-cgo-rich-model-copy=/);
    assert.match(form, /&quot;network&quot;: &quot;dhcp&quot;/);
    assert.doesNotMatch(form, /&quot;ip_address&quot;: &quot;192/);

    const devices = render(cards[4]);
    assert.equal((devices.match(/<tr data-cgo-rich-expression=/g) || []).length, 5);
    assert.match(devices, />4<\/span>\/5 Online/);
    assert.match(devices, /<select class="cgo-rich-form-control" data-cgo-rich-model-input="filter"/);

    const charts = render(cards[5]);
    assert.match(charts, /data-chart-type="line"[^]*<polyline/);
    assert.match(charts, /data-chart-type="bar"[^]*<rect/);
    assert.match(charts, /data-chart-type="pie"[^]*<path/);

    const diagram = cards[6].ast.children.find((node) => node.type === "svg");
    assert.equal(safeSvg.hasUnresolvedTemplateSyntax(diagram.markup), false);
    assert.match(diagram.markup, /<rect x="8"[^>]+>[^]*<rect x="122"[^>]+>[^]*<rect x="236"/);
    assert.match(diagram.markup, />SESAME<\/text>/);

    const popover = render(cards[7]);
    assert.match(popover, /<details class="cgo-rich-popover"><summary/);
    assert.match(popover, /data-cgo-rich-checklist-progress="checked" data-cgo-rich-checklist-total="3"/);
    assert.match(popover, /data-cgo-rich-checklist-requires="checked"[^>]* disabled>確認結果をコピー/);
    assert.match(popover, /data-cgo-rich-checklist-clear="checked">チェックをクリア/);
    assert.equal((popover.match(/data-cgo-rich-checklist-input="checked"/g) || []).length, 3);

    const underline = extracted.blocks.find(({ ast }) => ast.tag === "underline");
    assert.equal(underline.inline, true);
    assert.equal(render(underline), "<u>下線</u>");
    const formulas = extracted.blocks.filter(({ ast }) => ast.type === "math").map(render);
    assert.equal(formulas.length, 2);
    assert.match(formulas[0], /<mi>P<\/mi><mo>=<\/mo><mi>V<\/mi><mi>I<\/mi>/);
    assert.match(formulas[1], /<msubsup><mo>∫<\/mo><mn>0<\/mn><mi>t<\/mi><\/msubsup>/);
  }
});

test("keeps unsupported response calls inert and does not parse math in code examples", () => {
  const rich = loadRichMarkup();
  const source = [
    '{@body const [count,setCount]=DIL.useState(2)}',
    '<card><text>{count.constructor("return 9")()}</text>',
    '<button onClick={()=>fetch("https://example.test")}>外部操作</button>',
    '<button onClick={()=>setCount(3)}>更新</button></card>',
    '```text', '\\(P=VI\\)', '```',
  ].join("\n");
  const { blocks } = rich.extractBlocks(source);
  assert.equal(blocks.length, 1);
  const { ast, context } = blocks[0];
  const html = rich.renderBlock(ast, (value) => marked.parseInline(value.trim()), { context });
  assert.match(html, /<span>外部操作<\/span>/);
  assert.equal((html.match(/data-cgo-rich-model-actions=/g) || []).length, 1);
  assert.doesNotMatch(html, /\sonclick=|data-cgo-rich-expression=/i);
});

test("restores rich placeholders in text without substituting inside sanitized attributes", () => {
  const rich = loadRichMarkup();
  const { blocks: [block] } = rich.extractBlocks("<underline>example</underline>");
  const { token } = block;
  const rendered = "<u>$&amp; $' $`</u>";
  const link = `<a title="${token}">link</a>`;
  assert.equal(rich.replaceBlockToken(`<p>${token}</p>${link}<p>Before ${token} after</p>`, token, rendered),
    `${rendered}${link}<p>Before ${rendered} after</p>`);
});

test("uses outer loop objects in nested bar loops, SVG templates, and conditional badges", () => {
  const rich = loadRichMarkup();
  const safeSvg = loadSafeSvg();
  const source = [
    '<card>{#each [{t:"Heap",a:4096,b:3072},{t:"Block",a:3072,b:2048}] as d}',
    '<box>**{d.t}**',
    '{#each [{v:d.a,c:"#94a3b8"},{v:d.b,c:"#2563eb"}] as a}',
    '<row><box height={23} background={a.c} width={`${a.v/4096*100}%`}/><text>{(a.v/1024).toFixed(1)} KiB</text></row>',
    '{/each}',
    '<caption>差分：{((d.b-d.a)/1024).toFixed(2)} KiB</caption>',
    '</box>{/each}</card>',
    '<box border={{size:1,color:"#2563eb"}}>',
    '<svg viewBox="0 0 340 100">',
    '{#each [{a:0,b:3,c:"#94a3b8"},{a:3,b:8,c:"#2563eb"}] as d}',
    '<rect x={12+d.a*7} y="25" width={(d.b-d.a)*7-1} height="32" fill={d.c} fillOpacity={d.c==="#94a3b8"?.3:1}/>',
    '{/each}',
    '{#each [0,3,8] as n}<path d={`M${12+n*7} 59 v6`} stroke="currentColor"/><text x={12+n*7} y="79">{n}s</text>{/each}',
    '</svg>',
    '{#each [{n:"A",c:2},{n:"B",c:1},{n:"C",c:0}] as d}',
    '<box background={d.c===2?"#16a34a":d.c===1?"#2563eb":"surface-tertiary"}>',
    '{#if d.c===2}<icon name="check" color="#ffffff"/>{:else}<text color={d.c===1?"#ffffff":"secondary"}>{d.n}</text>{/if}',
    '</box>{/each}',
    '</box>',
  ].join("\n");

  for (const input of [source, rich.normalizeChatgptUiArtifacts(source)]) {
    const { blocks } = rich.extractBlocks(input);
    assert.equal(blocks.length, 2);
    const render = (block) => rich.renderBlock(block.ast, (value, { inline }) => (
      inline ? marked.parseInline(value.trim()) : marked.parse(value.trim())
    ), { context: block.context });

    const bars = render(blocks[0]);
    assert.match(bars, /<strong>Heap<\/strong>/);
    assert.match(bars, /width:100%;height:23px;background-color:#94a3b8/);
    assert.match(bars, /width:75%;height:23px;background-color:#2563eb/);
    assert.match(bars, /width:50%;height:23px;background-color:#2563eb/);
    assert.match(bars, />4&#46;0 KiB<\/span>/);
    assert.equal((bars.match(/差分：&#45;1&#46;00 KiB/g) || []).length, 2);
    assert.doesNotMatch(bars, /\{#each|\b[ad]\.\w+/);

    const diagram = blocks[1].ast.children.find((node) => node.type === "svg");
    assert.equal(safeSvg.hasUnresolvedTemplateSyntax(diagram.markup), false);
    assert.match(diagram.markup, /<rect x="12" y="25" width="20" height="32" fill="#94a3b8" fillOpacity="0\.3"/);
    assert.match(diagram.markup, /<path d="M68 59 v6"/);
    assert.match(diagram.markup, /<text x="68" y="79">8s<\/text>/);

    const badges = render(blocks[1]);
    assert.match(badges, /cgo-rich-has-border" style="border-width:1px;border-color:#2563eb"/);
    assert.match(badges, /data-icon="check" style="color:#ffffff"/);
    assert.match(badges, /style="color:#ffffff">B<\/span>/);
    assert.match(badges, /cgo-rich-color-secondary">C<\/span>/);
    assert.doesNotMatch(badges, />A<\/span>|data-cgo-rich-expression=/);
  }
});

test("renders numbered connected lists recursively inside a box", () => {
  const rich = loadRichMarkup();
  const source = `<box border radius="lg" padding={3} gap={2}>
<list marker="number" connector="solid" gap={2}>
<list-item>**基準RSSIを取得**\n\n最初の20秒間で基準を記録します。</list-item>
<list-item>**離脱直前のRSSIを計算**\n\n直近3サンプルの平均を計算します。</list-item>
<list-item>**基準値と比較**\n\n12dB以上弱くなっているか確認します。</list-item>
<list-item>**絶対的な電波強度を確認**\n\n−80dBm以下か確認します。</list-item>
</list>
</box>`;
  const result = rich.extractBlocks(source);
  const html = rich.renderBlock(result.blocks[0].ast, (value, options) => {
    const text = String(value).trim();
    return options.inline ? text : `<p>${text}</p>`;
  });

  assert.match(html, /<ol class="cgo-rich-list cgo-rich-list-number cgo-rich-gap-2 cgo-rich-list-connector-solid">/);
  assert.equal((html.match(/class="cgo-rich-list-item"/g) || []).length, 4);
  assert.doesNotMatch(html, /<list|&lt;list/);
});

test("converts unsupported ChatGPT UI components to readable Markdown fallbacks", () => {
  const rich = loadRichMarkup();
  const source = `<row align="start" gap={3}>
<AsyncImage query="Panasonic AQW614" aspectRatio="1:1"/>
<Entity category="product" value="Panasonic AQW614" disambig="PhotoMOS"/>

NOとNCの2回路を収めた半導体リレーです。
<Cite ref="turn1search3"/>
<Link url="https://industry.panasonic.com/aqw614" title="パナソニック公式製品ページ"/>
</row>`;

  const normalized = rich.normalizeChatgptUiArtifacts(source);

  assert.doesNotMatch(normalized, /AsyncImage|Entity|Cite|<Link/);
  assert.match(normalized, /Panasonic AQW614/);
  assert.match(normalized, /\[パナソニック公式製品ページ\]\(<https:\/\/industry\.panasonic\.com\/aqw614>\)/);

  const result = rich.extractBlocks(normalized);
  assert.equal(result.blocks.length, 1);
  assert.equal(result.blocks[0].ast.tag, "row");
});

test("preserves UI-looking tags inside Markdown code", () => {
  const rich = loadRichMarkup();
  const inline = 'Use `<Entity value="example"/>` literally.';
  const fenced = '```xml\n<AsyncImage query="example"/>\n```';

  assert.equal(rich.normalizeChatgptUiArtifacts(inline), inline);
  assert.equal(rich.normalizeChatgptUiArtifacts(fenced), fenced);
});

test("converts proprietary CodeBlock components to fenced Markdown", () => {
  const rich = loadRichMarkup();
  const normalized = rich.normalizeChatgptUiArtifacts(
    '<CodeBlock language="text">OPEN ── Relay\nCLOSE ── Relay</CodeBlock>'
  );

  assert.match(normalized, /```text\nOPEN ── Relay\nCLOSE ── Relay\n```/);
  assert.doesNotMatch(normalized, /CodeBlock/);

  const example = `<card>{#each ["example"] as item}<text>{item}</text>{/each}</card>`;
  const normalizedExample = rich.normalizeChatgptUiArtifacts(`<CodeBlock language="text">${example}</CodeBlock>`);
  assert.ok(normalizedExample.includes(`\`\`\`text\n${example}\n\`\`\``));
  assert.equal(rich.extractBlocks(normalizedExample).blocks.length, 0);
});

test("removes interactive button and label wrappers while preserving their readable text", () => {
  const rich = loadRichMarkup();
  const source = `<label>出力保持時間</label>
<button block color="primary" onClick={()=>GenUI.issueNewTurn("設定を検討")}>この設定で仕様を検討</button>`;

  const normalized = rich.normalizeChatgptUiArtifacts(source);

  assert.doesNotMatch(normalized, /<\/?(?:button|label)|onClick|issueNewTurn/);
  assert.match(normalized, /出力保持時間/);
  assert.match(normalized, /この設定で仕様を検討/);
});

test("removes residual GenUI control syntax after rich-block expansion", () => {
  const rich = loadRichMarkup();
  const source = `{modes.find(x=>x.value===mode).desc}
{#if mode==="tag"}
出力保持時間
{:else if mode==="moving" || mode==="open"}
動作タイムアウト時は自動OFF。
{:else}
起動時はOFF。
{/if}`;

  const stripped = rich.stripUiControlSyntax(source);

  assert.doesNotMatch(stripped, /modes\.find|\{[#/:@]|\{modes/);
  assert.match(stripped, /出力保持時間/);
  assert.match(stripped, /動作タイムアウト時は自動OFF/);
  assert.match(stripped, /起動時はOFF/);
});

test("keeps supported body and each directives until the rich parser expands them", () => {
  const rich = loadRichMarkup();
  const source = `{@body const items = [{value:"a",label:"A"}]}
<box>{#each items as item}<text>{item.label}</text>{/each}</box>`;

  const normalized = rich.normalizeChatgptUiArtifacts(source);
  const extracted = rich.extractBlocks(normalized);

  assert.match(normalized, /\{@body/);
  assert.match(normalized, /\{#each/);
  assert.equal(extracted.blocks.length, 1);
  assert.doesNotMatch(extracted.blocks[0].markup, />A</);
  const rendered = rich.renderBlock(extracted.blocks[0].ast, (value) => String(value).trim());
  assert.match(rendered, />A</);
});

test("renders responsive grids, nested surfaces, and the newer icon names", () => {
  const rich = loadRichMarkup();
  const source = `<box border radius="lg" padding={3} gap={3}>
<grid columns={2} gap={3}>
<grid-item><box gap={2}><row><icon name="house" color="success"/>**帰宅・駐車**</row><box background="surface-secondary" padding={3}><icon name="arrow-down"/></box></box></grid-item>
<grid-item><box gap={2}><row><icon name="car-front"/>**再出発**</row><box background="surface-secondary" padding={3}><icon name="arrow-down"/></box></box></grid-item>
</grid>
</box>`;
  const result = rich.extractBlocks(source);
  const html = rich.renderBlock(result.blocks[0].ast, (value) => String(value).trim());

  assert.match(html, /cgo-rich-grid-columns-2/);
  assert.equal((html.match(/class="cgo-rich-grid-item"/g) || []).length, 2);
  assert.match(html, /cgo-rich-background-surface-secondary/);
  assert.match(html, /data-icon="house"/);
  assert.match(html, /data-icon="car-front"/);
  assert.match(html, /data-icon="arrow-down"/);
});

test("extracts safe inline text and standalone captions outside boxes", () => {
  const rich = loadRichMarkup();
  const source = `| 値 | 意味 |\n|---|---|\n| confirmed | <text color="success" weight="medium">離脱傾向を確認</text> |\n\n<caption>その他の条件が正常な場合の例です。</caption>`;
  const result = rich.extractBlocks(source);
  const rendered = result.blocks.map((block) => rich.renderBlock(
    block.ast,
    (value) => String(value).trim(),
    { context: block.context }
  ));

  assert.equal(result.blocks.length, 2);
  assert.match(result.source, /\| confirmed \| .*CGORICHBLOCK0.* \|/);
  assert.match(rendered[0], /^<span class="cgo-rich-text/);
  assert.match(rendered[0], /cgo-rich-color-success/);
  assert.match(rendered[1], /^<div class="cgo-rich-caption">/);
});

test("renders BLE diagrams with centered columns and device icons", () => {
  const rich = loadRichMarkup();
  const source = `<box border radius="lg" padding={3} gap={3}>
**これまでの実験**
<row align="center">
  <box flex={1} background="surface-secondary" radius="md" padding={3} align="center">
    <icon name="door-open" size="2xl"/>
    **純正Open Sensor 2**
    <caption>Central</caption>
  </box>
  <col align="center" gap=1>
    <caption>BLE</caption>
    <icon name="arrow-left-right" size="xl"/>
  </col>
  <box flex={1} border radius="md" padding={3} align="center">
    <icon name="cpu" size="2xl"/>
    **ESP32**
    <caption>仮想Hub3</caption>
  </box>
</row>
<caption>開閉通知は取得できたが、正常な通信終了条件が不明。</caption>
<divider/>
**新しい実験**
<row align="center">
  <box flex={1} border radius="md" padding={3} align="center">
    <icon name="cpu" size="2xl"/>
    **ESP32**
    <caption>仮想Open Sensor 2</caption>
  </box>
  <col align="center" gap=1>
    <caption>BLE</caption>
    <icon name="arrow-left-right" size="xl"/>
  </col>
  <box flex={1} background="surface-secondary" radius="md" padding={3} align="center">
    <icon name="router" size="2xl"/>
    **純正Hub3**
    <caption>Peripheral</caption>
  </box>
</row>
<caption>純正Hub3からの応答を復号して直接観測する。</caption>
</box>`;
  for (const input of [source, rich.normalizeChatgptUiArtifacts(source)]) {
    const { blocks } = rich.extractBlocks(input);
    assert.equal(blocks.length, 1);
    const html = rich.renderBlock(blocks[0].ast, (value, { inline }) =>
      inline ? marked.parseInline(value.trim()) : marked.parse(value.trim()));

    assert.equal((html.match(/class="cgo-rich-col cgo-rich-box cgo-rich-gap-1 cgo-rich-align-center"><div class="cgo-rich-caption">BLE<\/div><span[^>]*data-icon="arrow-left-right"/g) || []).length, 2);
    assert.equal((html.match(/cgo-rich-flex-1/g) || []).length, 4);
    for (const icon of ["door-open", "cpu", "router"]) {
      assert.match(html, new RegExp(`data-icon="${icon}"`));
    }
    assert.doesNotMatch(html, /data-icon="file"|&lt;\/?col\b|<\/?col\b/);
    assert.match(html, /<strong>純正Open Sensor 2<\/strong>/);
    assert.match(html, /<strong>純正Hub3<\/strong>/);
  }
});

test("preserves a complete SVG with text elements inside a box", () => {
  const rich = loadRichMarkup();
  const safeSvg = loadSafeSvg();
  const source = `<box gap={2}>
<svg viewBox="0 0 340 240" width="100%" xmlns="http://www.w3.org/2000/svg">
  <g fill="none" stroke="#16a2b5" strokeWidth="1.4" strokeDasharray="5 4">
    <path d="M175 37 L129 125 L241 154 Z"/>
  </g>
  <g fontSize="11" fontWeight="600">
    <text x="192" y="35">上面</text>
    <text x="126" y="233">パレット＋積荷</text>
  </g>
</svg>
<caption>概念図：上方と側方から計測する構成。</caption>
</box>`;
  const result = rich.extractBlocks(source);
  const svgNode = result.blocks[0].ast.children.find((child) => child.type === "svg");
  const sanitizer = { sanitize: (markup) => markup };
  const html = rich.renderBlock(result.blocks[0].ast, (value) => {
    const extracted = safeSvg.extractBlocks(value);
    if (!extracted.blocks.length) return String(value).trim();
    return safeSvg.restoreBlocks(
      `<p>${extracted.blocks[0].token}</p>`,
      extracted,
      sanitizer
    );
  });

  assert.ok(svgNode);
  assert.match(svgNode.markup, /<text x="192" y="35">上面<\/text>/);
  assert.equal((html.match(/<text\b/g) || []).length, 2);
  assert.match(html, /class="cgo-inline-svg"/);
  assert.match(html, /stroke-width="1.4"/);
  assert.match(html, /font-size="11"/);
  assert.match(html, /class="cgo-rich-caption"/);
  assert.doesNotMatch(html, /class="cgo-rich-text/);
});
const testSource = `{@body const [payload,setPayload]=DIL.useState(40)}
<card gap={3}>
<slider min={24} max={512} step={4} value={payload} onChange={setPayload}/>
{#each [23,64,128,185,247] as mtu}
<box gap={1}><row><text>{Math.ceil(payload/(mtu-5))} 回送信</text></row>
<row gap="2px">
{#each Array.from({length:Math.ceil(payload/(mtu-5))},(_,i)=>Math.min(mtu-5,payload-i*(mtu-5))) as n}
<box flex={n+5} background={mtu===23?"#d97706":"#16a34a"} height={18} radius="sm"/>
{/each}
<box flex={Math.max(0,payload+Math.ceil(payload/18)*5-(payload+Math.ceil(payload/(mtu-5))*5))}/>
</row><caption>{payload+Math.ceil(payload/(mtu-5))*5} B</caption></box>
{/each}</card>`;
test("renders reactive packet segmentation for MTU and payload", () => {
  const {CGORichMarkup: rich, CGORichExpressions: expressions} = loadRichMarkupContext();
  const {blocks} = rich.extractBlocks(testSource);
  assert.equal(blocks.length, 1);
  const html = rich.renderBlock(blocks[0].ast, (value) => marked.parseInline(value.trim()), {context: blocks[0].context});
  assert.match(html, /gap:2px/);
  assert.match(html, /flex:23 1 0px;[^"]*height:18px;background-color:#d97706/);
  assert.match(html, />55<\/span> B/);
  assert.doesNotMatch(html, /\{Math\.ceil|\{#each/);
  const bindings = Array.from(html.matchAll(/data-cgo-rich-expression="([^"]+)"/g), match => JSON.parse(match[1].replace(/&quot;/g,'"').replace(/&amp;/g,'&').replace(/&lt;/g,'<').replace(/&gt;/g,'>')));
  const visible = payload => bindings.filter(binding => binding.target === "hidden" && expressions.evaluate(binding.ast, {payload}));
  assert.equal(visible(40).length, 7);
  assert.equal(visible(512).length, 29+9+5+3+3);
  const flex = bindings.filter(binding => binding.target === "flex");
  assert.equal(expressions.evaluate(flex[0].ast, {payload: 512}), 23);
  assert.equal(expressions.evaluate(flex[28].ast, {payload: 512}), 13);
});

test("renders editable array states and reactive conditional SVG waveforms", () => {
  const { CGORichMarkup: rich, CGORichExpressions: expressions } = loadRichMarkupContext();
  const source = `{@body const [mode,setMode]=DIL.useState("locked")}
{@body const [locks,setLocks]=DIL.useState(["locked","locked","unlocked"])}
{@body const count=locks.filter(x=>x===mode).length}
{@body const total=locks.filter(x=>x!=="disabled").length}
<card gap={3}>
<row><select value={mode} onChange={setMode} options={[{"label":"全施錠","value":"locked"},{"label":"全解錠","value":"unlocked"},{"label":"なし","value":"off"}]}/></row>
{#each locks as l,i}
<row>**L{i+1}**<spacer/><select value={l} onChange={v=>setLocks(old=>old.map((x,j)=>j===i?v:x))} options={[{"label":"施錠","value":"locked"},{"label":"解錠","value":"unlocked"},{"label":"異常","value":"jammed"},{"label":"未使用","value":"disabled"}]}/></row>
{/each}
{@body const pattern=mode==="off"||!total?"off":locks.includes("jammed")?"jammed":locks.includes("moving")?"moving":locks.includes("unknown")?"unknown":count===total?"on":count===2?"two":count===1?"one":"off"}
<row><text>{({off:"消灯",on:"常時点灯",one:"1回点滅",two:"2回点滅",moving:"動作中",unknown:"状態不明",jammed:"異常点滅"})[pattern]}</text></row>
<svg viewBox="0 0 300 36" width="100%">
<rect x="0" y="4" width="300" height="28" rx="4" fill="#888888" opacity=".13"/>
{#each Array.from({length:120},(_,i)=>i) as i}
{#if pattern==="on"||(pattern==="one"&&i*25%1500<250)||(pattern==="two"&&i*25%1500<1000&&i*25%500<250)||(pattern==="moving"&&i*25%500<250)||(pattern==="unknown"&&i*25%2000<100)||(pattern==="jammed"&&i*25%200<100)}
<rect x={i*2.5} y="4" width="2.6" height="28" fill="#3288ef"/>
{/if}
{/each}
</svg></card>`;
  for (const input of [source, rich.normalizeChatgptUiArtifacts(source)]) {
    const { blocks } = rich.extractBlocks(input);
    assert.equal(blocks.length, 1);
    const html = rich.renderBlock(blocks[0].ast, (value, { inline }) => value.trim().startsWith("<svg") ? value.trim() : inline ? marked.parseInline(value.trim()) : marked.parse(value.trim()), { context: blocks[0].context });
    assert.equal((html.match(/<select /g) || []).length, 4);
    for (let index = 0; index < 3; index++) {
      assert.match(html, new RegExp('data-cgo-rich-model-input="locks" data-cgo-rich-model-path="' + index + '"'));
      assert.match(html, new RegExp('<strong>L' + (index + 1) + '</strong>'));
    }
    assert.match(html, />2回点滅<\/span>/);
    assert.equal((html.match(/<g id="[^"]+" opacity="[01]">/g) || []).length, 120);
    assert.equal((html.match(/<g id="[^"]+" opacity="1">/g) || []).length, 40);
    assert.doesNotMatch(html, /<cgo-condition|\{#each/);
    const encoded = html.match(/data-cgo-rich-svg-bindings="([^"]+)"/)[1];
    const bindings = JSON.parse(encoded.replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>'));
    const derived = Object.entries(blocks[0].context.derived);
    for (const [mode, locks, expected, illuminated] of [
      ["locked", ["locked","locked","locked"], "on", 120],
      ["off", ["locked","locked","locked"], "off", 0],
      ["locked", ["jammed","locked","unlocked"], "jammed", 60],
      ["locked", ["disabled","disabled","disabled"], "off", 0],
    ]) {
      const values = { mode, locks };
      expressions.updateDerived(values, derived);
      assert.equal(values.pattern, expected);
      assert.equal(bindings.filter(({ attrs }) => expressions.evaluate(attrs[0].ast, values)).length, illuminated);
    }
  }
});
