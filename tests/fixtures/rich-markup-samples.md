{@body const [counter,setCounter]=DIL.useState(0)}
{@body const [enabled,setEnabled]=DIL.useState(true)}
{@body const [mode,setMode]=DIL.useState("auto")}
{@body const [voltage,setVoltage]=DIL.useState(12)}
{@body const [current,setCurrent]=DIL.useState(0.5)}
{@body const [hours,setHours]=DIL.useState(8)}
{@body const [name,setName]=DIL.useState("ESP32-C3")}
{@body const [ip,setIp]=DIL.useState("192.168.0.100")}
{@body const [dhcp,setDhcp]=DIL.useState("dhcp")}
{@body const [date,setDate]=DIL.useState("2026-12-11")}
{@body const [memo,setMemo]=DIL.useState("")}
{@body const devices=[{name:"Gateway",type:"Wi-Fi",online:true,rssi:-42},{name:"Sensor A",type:"BLE",online:true,rssi:-68},{name:"Sensor B",type:"BLE",online:false,rssi:null},{name:"Controller",type:"MQTT",online:true,rssi:-55},{name:"Sensor C",type:"BLE",online:true,rssi:-76}]}
{@body const [filter,setFilter]=DIL.useState("all")}
{@body const [checked,setChecked]=DIL.useState([false,false,false])}

## Sample 01 — 基本表示とレイアウト

<card gap={3}>
  <row align="center">
    <box background="surface-secondary" radius="lg" size="48px" align="center" justify="center">
      <icon name="cpu" size="3xl"/>
    </box>
    <box gap=0>
      <title size="xl">ESP32 Gateway</title>
      <caption>Firmware v1.0.143</caption>
    </box>
    <spacer/>
    <badge color="success"><icon name="check-circle" size="xs"/> Online</badge>
  </row>
  <divider/>
  <grid columns={3} gap={2}>
    <grid-item>
      <box background="surface-secondary" radius="md" padding={3}>
        <caption>温度</caption>
        <title size="2xl" tabularNums={true}>24.8 °C</title>
        <text color="secondary" size="xs">正常範囲内</text>
      </box>
    </grid-item>
    <grid-item>
      <box background="surface-secondary" radius="md" padding={3}>
        <caption>信号強度</caption>
        <title size="2xl">−54 dBm</title>
        <text color="success" size="xs">良好</text>
      </box>
    </grid-item>
    <grid-item>
      <box background="surface-secondary" radius="md" padding={3}>
        <caption>稼働時間</caption>
        <title size="2xl">128 h</title>
        <text color="secondary" size="xs">連続稼働中</text>
      </box>
    </grid-item>
  </grid>
  <row align="center">
    <text size="sm">メモリ使用率</text>
    <spacer/>
    **38%**
  </row>
  <box height="8px" radius="full" background="surface-tertiary" clip={true}>
    <box height="8px" radius="full" background="#3b82f6" width="38%"/>
  </box>
  <divider/>
  <row align="center">
    <icon name="wifi" color="success"/>
    Wi-Fi connected
    <spacer/>
    <text color="secondary" size="sm">192.168.0.100</text>
  </row>
  <row align="center">
    <icon name="bluetooth" color="info"/>
    Bluetooth LE
    <spacer/>
    <text size="sm">3 devices</text>
  </row>
</card>

<caption>検証対象：カード、グリッド、入れ子、アイコン、文字サイズ、色、背景、余白、進捗表示。</caption>

## Sample 02 — 状態管理と条件分岐

<card gap={3}>
  <caption>操作カウンター</caption>
  <row align="center" justify="center" gap={6}>
    <button uniform={true} variant="outline" onClick={()=>setCounter(v=>v-1)}><icon name="minus"/></button>
    <title size="2xl" tabularNums={true}>{counter}</title>
    <button uniform={true} variant="outline" onClick={()=>setCounter(v=>v+1)}><icon name="plus"/></button>
  </row>
  <button variant="outline" block={true} onClick={()=>setCounter(0)}>リセット</button>
  <divider/>
  <checkbox checked={enabled} onChange={setEnabled}>コントローラーを有効にする</checkbox>
  <segmented-control value={mode} onChange={setMode} disabled={!enabled} options={[{"label":"自動","value":"auto"},{"label":"手動","value":"manual"},{"label":"監視","value":"monitor"}]}/>
  {#if !enabled}
    <row>
      <icon name="power" color="secondary"/>
      **停止中**
    </row>
  {:else if mode==="auto"}
    <row>
      <icon name="refresh-cw" color="success"/>
      **自動制御モード**
    </row>
    <caption>センサーの状態に応じて自動制御します。</caption>
  {:else if mode==="manual"}
    <row>
      <icon name="hand"/>
      **手動制御モード**
    </row>
    <caption>ユーザー操作によって制御します。</caption>
  {:else}
    <row>
      <icon name="eye"/>
      **監視専用モード**
    </row>
    <caption>状態を取得しますが、制御は行いません。</caption>
  {/if}
</card>

<caption>検証対象：状態変数、イベント、数値更新、条件分岐、操作の無効化。</caption>

## Sample 03 — リアルタイム計算

<card gap={4}>
  **DC電源・消費電力シミュレーター**
  <row align="center">
    <label>電源電圧</label>
    <spacer/>
    <title size="lg">{voltage} V</title>
  </row>
  <slider min={3} max={30} step={0.1} value={voltage} onChange={setVoltage} marks={[{"value":3,"label":"3 V"},{"value":12,"label":"12 V"},{"value":24,"label":"24 V"},{"value":30,"label":"30 V"}]}/>
  <row align="center">
    <label>消費電流</label>
    <spacer/>
    <title size="lg">{current.toFixed(2)} A</title>
  </row>
  <slider min={0} max={3} step={0.05} value={current} onChange={setCurrent}/>
  <row align="center">
    <label>稼働時間</label>
    <spacer/>
    <title size="lg">{hours} h</title>
  </row>
  <slider min={1} max={24} step={1} value={hours} onChange={setHours}/>
  <divider/>
  <grid columns={2}>
    <grid-item>
      <caption>消費電力</caption>
      <title size="2xl" tabularNums={true}>{(voltage*current).toFixed(2)} W</title>
    </grid-item>
    <grid-item>
      <caption>消費電力量</caption>
      <title size="2xl" tabularNums={true}>{(voltage*current*hours).toFixed(2)} Wh</title>
    </grid-item>
  </grid>
  <math block={true} value={`P = ${voltage} \\times ${current} = ${(voltage*current).toFixed(2)}\\ \\mathrm{W}`}/>
  <svg viewBox="0 0 300 90" width="100%">
    <rect x="10" y="26" width="280" height="22" rx="6" fill="#888888" opacity=".15"/>
    <rect x="10" y="26" width={280*voltage*current/90} height="22" rx="6" fill="#3b82f6"/>
    {#each [0,30,60,90] as v}
      <line x1={10+280*v/90} x2={10+280*v/90} y1="51" y2="57" stroke="currentColor" opacity=".5"/>
      <text x={10+280*v/90} y="72" textAnchor="middle" fontSize="10" fill="currentColor">{v}W</text>
    {/each}
    <text x="150" y="17" textAnchor="middle" fontSize="12" fill="currentColor">Power consumption</text>
  </svg>
  <button variant="outline" onClick={()=>{setVoltage(12);setCurrent(0.5);setHours(8)}}>初期値に戻す</button>
</card>

<caption>検証対象：スライダー、浮動小数点演算、数値フォーマット、動的数式、SVG描画。</caption>

## Sample 04 — 入力フォーム

<card gap={3}>
  <title size="lg">ネットワーク設定</title>
  <label>デバイス名</label>
  <input value={name} onChange={setName} placeholder="Device name"/>
  <label>IPアドレス取得方法</label>
  <radio-group direction="col" value={dhcp} onChange={setDhcp}>
    <radio value="dhcp">DHCP（自動取得）</radio>
    <radio value="static">固定IPアドレス</radio>
  </radio-group>
  {#if dhcp==="static"}
    <label>固定IPアドレス</label>
    <input value={ip} onChange={setIp} placeholder="192.168.0.100"/>
  {/if}
  <label>検証日</label>
  <date-picker value={date} onChange={setDate} block={true}/>
  <label>備考</label>
  <textarea value={memo} onChange={setMemo} placeholder="検証時のメモを入力してください" rows={3}/>
  <divider/>
  <caption>設定内容のプレビュー</caption>
  <box background="surface" radius="md" padding={3}>
    <text preserveWhitespace={true} size="sm">{JSON.stringify({device:name,network:dhcp,...(dhcp==="static"?{ip_address:ip}:{}),test_date:date,note:memo},null,2)}</text>
  </box>
  <button block={true} onClick={()=>GenUI.copy(JSON.stringify({device:name,network:dhcp,...(dhcp==="static"?{ip_address:ip}:{}),test_date:date,note:memo},null,2))}><icon name="copy" size="sm"/> JSONをコピー</button>
</card>

<caption>検証対象：文字入力、複数行入力、ラジオボタン、日付選択、条件付き入力欄、JSON生成、コピー操作。</caption>

## Sample 05 — 動的テーブルとフィルタリング

<card gap={3}>
  <row align="center">
    **接続デバイス一覧**
    <spacer/>
    <caption>{devices.filter(d=>d.online).length}/{devices.length} Online</caption>
  </row>
  <select value={filter} onChange={setFilter} options={[{"label":"すべてのデバイス","value":"all"},{"label":"オンラインのみ","value":"online"},{"label":"オフラインのみ","value":"offline"},{"label":"BLEデバイスのみ","value":"ble"}]}/>
  <table>
    <table-row>
      <table-cell>デバイス</table-cell>
      <table-cell>方式</table-cell>
      <table-cell>状態</table-cell>
      <table-cell align="end">RSSI</table-cell>
    </table-row>
    {#each devices.filter(d=>filter==="all"||(filter==="online"&&d.online)||(filter==="offline"&&!d.online)||(filter==="ble"&&d.type==="BLE")) as d}
      <table-row>
        <table-cell>**{d.name}**</table-cell>
        <table-cell>{d.type}</table-cell>
        <table-cell>
          {#if d.online}
            <text color="success" size="sm"><icon name="circle-check" size="xs"/> Online</text>
          {:else}
            <text color="danger" size="sm"><icon name="circle-x" size="xs"/> Offline</text>
          {/if}
        </table-cell>
        <table-cell align="end">{d.rssi===null?"—":`${d.rssi} dBm`}</table-cell>
      </table-row>
    {/each}
  </table>
  <caption>{devices.filter(d=>filter==="all"||(filter==="online"&&d.online)||(filter==="offline"&&!d.online)||(filter==="ble"&&d.type==="BLE")).length} 件表示</caption>
</card>

<caption>検証対象：配列、繰り返し、フィルタリング、テーブル、条件付きセル、ドロップダウン。</caption>

## Sample 06 — グラフ表示

<card gap={2}>
  **温湿度センサー測定結果**
  <caption>24時間の温度変化（サンプル）</caption>
  <Chart content={{"chartType":"line","xKey":"time","series":[{"dataKey":"inside","label":"室内","valueSuffix":"℃"},{"dataKey":"outside","label":"屋外","valueSuffix":"℃"}],"data":[{"time":"0:00","inside":21,"outside":8},{"time":"4:00","inside":20,"outside":6},{"time":"8:00","inside":22,"outside":10},{"time":"12:00","inside":25,"outside":16},{"time":"16:00","inside":24,"outside":14},{"time":"20:00","inside":22,"outside":9},{"time":"24:00","inside":21,"outside":7}]}}/>
  <divider/>
  **デバイス別通信回数**
  <Chart content={{"chartType":"bar","xKey":"device","series":[{"dataKey":"success","label":"成功"},{"dataKey":"failed","label":"失敗"}],"data":[{"device":"A","success":285,"failed":3},{"device":"B","success":271,"failed":17},{"device":"C","success":288,"failed":0},{"device":"D","success":280,"failed":8}]}}/>
  <divider/>
  **接続方式の構成比**
  <Chart content={{"chartType":"pie","nameKey":"type","valueKey":"count","series":[{"dataKey":"count"}],"data":[{"type":"Wi-Fi","count":42},{"type":"BLE","count":28},{"type":"Zigbee","count":20},{"type":"Thread","count":10}]}}/>
</card>

<caption>検証対象：折れ線グラフ、複数系列、棒グラフ、円グラフ、構造化データ。</caption>

## Sample 07 — SVGによる構成図

<card gap={2}>
  **IoTシステム構成図**
  <svg viewBox="0 0 340 250" width="100%">
    <rect x="110" y="10" width="120" height="48" rx="8" fill="#3b82f6" fillOpacity=".12" stroke="#3b82f6"/>
    <text x="170" y="30" fontSize="12" textAnchor="middle" fill="currentColor" fontWeight="bold">Home Assistant</text>
    <text x="170" y="46" fontSize="10" textAnchor="middle" fill="currentColor">MQTT Broker</text>
    <path d="M170 58 V103" stroke="currentColor" strokeWidth="1.5" fill="none"/>
    <path d="M165 95 L170 103 L175 95" fill="none" stroke="currentColor"/>
    <text x="182" y="84" fontSize="10" fill="currentColor">Wi-Fi</text>
    <rect x="110" y="104" width="120" height="48" rx="8" fill="#16a34a" fillOpacity=".12" stroke="#16a34a"/>
    <text x="170" y="124" fontSize="12" textAnchor="middle" fill="currentColor" fontWeight="bold">ESP32 Gateway</text>
    <text x="170" y="140" fontSize="10" textAnchor="middle" fill="currentColor">BLE / MQTT</text>
    <path d="M170 152 V178 H56 V201 M170 178 V201 M170 178 H284 V201" fill="none" stroke="currentColor" strokeDasharray="4 3" strokeWidth="1.5"/>
    {#each ["Sensor A","Sensor B","SESAME"] as device,i}
      <rect x={8+i*114} y="201" width="96" height="36" rx="6" fill="#888888" fillOpacity=".10" stroke="#888888"/>
      <circle cx={22+i*114} cy="219" r="4" fill="#16a34a"/>
      <text x={61+i*114} y="223" textAnchor="middle" fontSize="11" fill="currentColor">{device}</text>
    {/each}
  </svg>
  <row justify="center" gap={4}>
    <caption>― Wi-Fi / MQTT</caption>
    <caption>┄ BLE</caption>
  </row>
</card>

<caption>検証対象：SVG図形、座標、線、文字、繰り返しによる図形生成。</caption>

## Sample 08 — ポップオーバーと操作の連動

<card gap={3}>
  <row align="center">
    **システム初期化前の確認**
    <spacer/>
    <popover>
      <popover-trigger>
        <button variant="ghost" uniform={true}><icon name="info"/></button>
      </popover-trigger>
      <popover-content side="bottom">
        <box gap={2} width="220px">
          **テスト用ポップオーバー**
          <text size="sm">この操作はシミュレーションです。実際の機器への通信は行いません。</text>
        </box>
      </popover-content>
    </popover>
  </row>
  {#each ["現在の設定をバックアップした","接続デバイスを確認した","初期化の影響を理解した"] as item,i}
    <checkbox checked={checked[i]} onChange={v=>setChecked(old=>old.map((x,j)=>i===j?v:x))}>{item}</checkbox>
  {/each}
  <box height="6px" background="surface-tertiary" radius="full" clip={true}>
    <box height="6px" background="#16a34a" radius="full" width={`${checked.filter(Boolean).length/3*100}%`}/>
  </box>
  <caption>{checked.filter(Boolean).length} / 3 項目確認済み</caption>
  <button block={true} disabled={!checked.every(Boolean)} onClick={()=>GenUI.copy("初期化前チェック：全項目確認済み")}>確認結果をコピー</button>
  <button block={true} variant="ghost" onClick={()=>setChecked([false,false,false])}>チェックをクリア</button>
</card>

<caption>検証対象：ポップオーバー、複数状態の集計、ボタンの有効化条件、操作による状態初期化。</caption>

---

## Sample 09 — Markdownとの混在

通常の文章の途中に **太字**、*斜体*、~~取り消し線~~、<underline>下線</underline>、`インラインコード`、<text color="success" inline={true}>色付きテキスト</text>を混在させたサンプルです。

> これは引用ブロックのサンプルです。
> 複数行にわたる文章を含みます。

| 項目 | 設定値 |
|---|---|
| GPIO | 10 |
| Mode | OUTPUT |
| Initial state | LOW |

```cpp
constexpr int LED_PIN = 10;

void setup() {
    pinMode(LED_PIN, OUTPUT);
    digitalWrite(LED_PIN, LOW);
}
```

インライン数式：\(P=VI\)

 ブロック数式：

\[
E=\int_0^t V(\tau)I(\tau)\,d\tau
\]

<box border radius="md" padding={3}>
  **コンテナ内部のMarkdown**

  通常の文章と `コード` を含みます。

  - 項目A
  - 項目B
  - 項目C

  <divider/>
  <row align="center">
    <icon name="check-circle" color="success"/>
    コンテナ内のUI要素
  </row>
</box>

<caption>検証対象：MarkdownとUIマークアップの混在、コードブロック、数式、入れ子構造。</caption>
