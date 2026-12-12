const BOARD_PROFILES={
  esp32_30:{id:'esp32_30',name:'ESP32 DevKit · 30-pin (WROOM)',family:'classic',pins:[4,5,13,14,15,16,17,18,19,21,22,23,25,26,27,32,33],sensePins:[32,33],sda:21,scl:22,model:'esp32-devkitc-v4',warning:'Classic ESP32 WROOM pinout. GPIO6–11 are flash-connected and intentionally excluded.',headers:{4:11,5:10,13:14,14:13,15:16,16:28,17:27,18:25,19:24,21:33,22:34,23:37,25:7,26:8,27:12,32:6,33:5}},
  esp32_38:{id:'esp32_38',name:'ESP32 DevKit · 38-pin (WROOM)',family:'classic',pins:[0,1,2,3,4,5,12,13,14,15,16,17,18,19,21,22,23,25,26,27,32,33,34,35,36,39],sensePins:[32,33,34,35,36,39],sda:21,scl:22,model:'esp32-devkitc-v4',warning:'38-pin classic ESP32 reference. GPIO34–39 are input-only; GPIO6–11 are flash-connected and excluded.',headers:{0:25,1:35,2:24,3:34,4:11,5:10,12:13,13:14,14:12,15:16,16:28,17:27,18:25,19:24,21:33,22:34,23:37,25:7,26:8,27:12,32:6,33:5,34:4,35:3,36:2,39:1}},
  esp32_mini_s3:{id:'esp32_mini_s3',name:'ESP32 Mini · compact S3 reference',family:'s3',pins:[1,2,3,4,5,6,7,8,9,10,11,12,13,14,17,18,21,38,43,44,47,48],sensePins:[1,2,3,4,5,6,7,8,9,10,11,12,13,14],sda:8,scl:9,model:'esp32-mini-s3',warning:'“ESP32 Mini” is not a universal pinout. This profile follows the Arduino Nano ESP32 compact S3 mapping; verify the exact board silkscreen.',headers:{1:'A0',2:'A1',3:'A2',4:'A3',5:'D2',6:'D3',7:'D4',8:'D5',9:'D6',10:'D7',11:'A4',12:'A5',13:'A6',14:'A7',17:'D8',18:'D9',21:'D10',38:'D11',47:'D12',48:'D13',43:'D1',44:'D0'}},
  esp32_s3:{id:'esp32_s3',name:'ESP32-S3-DevKitC-1',family:'s3',pins:[0,1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,20,21,26,27,28,29,30,31,32,33,34,35,36,37,38,39,40,41,42,43,44,45,46,47,48],sensePins:[1,2,3,4,5,6,7,8,9,10,11,12,13,14],sda:8,scl:9,model:'esp32-s3-devkitc-1',warning:'ESP32-S3 DevKitC-1 profile. GPIO35–37 may be reserved by Octal flash/PSRAM; GPIO19/20 are USB; GPIO43/44 are UART.',headers:{0:1,1:2,2:3,3:4,4:5,5:6,6:7,7:8,8:9,9:10,10:11,11:12,12:13,13:14,14:15,15:16,16:17,17:18,18:19,19:20,20:21,21:22,26:1,27:2,28:3,29:4,30:5,31:6,32:7,33:8,34:9,35:10,36:11,37:12,38:13,39:14,40:15,41:16,42:17,43:18,44:19,45:20,46:21,47:22,48:23}}
};
let activeBoard=BOARD_PROFILES.esp32_30;
let PINS=activeBoard.pins, SENSE_PINS=activeBoard.sensePins;
const TYPE_NAMES={I:'I²C device',D:'DHT11 / DHT22',S:'Signal sensor',B:'Button or switch',Z:'Buzzer',O:'LED or relay'};
const KIND_TO_TYPE={i2c:'I',dht:'D',sensor:'S',button:'B',buzzer:'Z',led_or_relay:'O'};
const COMPONENT_CATALOG=[
  {id:'hcsr04',name:'HC-SR04 ultrasonic',search:'hc-sr04 ultrasonic distance echo trigger proximity',type:'S',arg:27,gpioCount:2,detail:'2 GPIOs: Echo input + Trigger output',cad:'https://www.innerscene.com/tools/library/3d-parts/hc-sr04-ultrasonic-module-6c2aeced'},
  {id:'oled096',name:'0.96″ SSD1306 OLED',search:'oled ssd1306 display i2c screen',type:'I',arg:60,gpioCount:0,detail:'I²C address 0x3C · shared SDA/SCL',cad:'https://www.innerscene.com/tools/library/3d-parts/0-96-inch-oled-breakout-e4780aab'},
  {id:'lcd1602',name:'16×2 character LCD',search:'lcd 1602 character display i2c screen',type:'I',arg:39,gpioCount:0,detail:'I²C backpack address 0x27 · shared SDA/SCL',cad:'https://www.innerscene.com/tools/library/3d-parts/16-x-2-character-lcd-75d8c18b'},
  {id:'bme280',name:'BME280 environmental sensor',search:'bme280 temperature humidity pressure i2c',type:'I',arg:118,gpioCount:0,detail:'I²C address 0x76 · shared SDA/SCL',cad:'https://www.innerscene.com/tools/library/3d-parts'},
  {id:'mpu6050',name:'MPU6050 motion sensor',search:'mpu6050 imu accelerometer gyroscope i2c',type:'I',arg:104,gpioCount:0,detail:'I²C address 0x68 · shared SDA/SCL',cad:'https://www.innerscene.com/tools/library/3d-parts'},
  {id:'dht22',name:'DHT22 temperature / humidity',search:'dht22 am2302 temperature humidity',type:'D',arg:4,gpioCount:1,detail:'1 GPIO: DATA input',cad:'https://www.innerscene.com/tools/library/3d-parts/dht22-temperature-humidity-sensor-abafcbea'},
  {id:'dht11',name:'DHT11 temperature / humidity',search:'dht11 temperature humidity',type:'D',arg:4,gpioCount:1,detail:'1 GPIO: DATA input',cad:'https://www.innerscene.com/tools/library/3d-parts/dht11-temperature-and-humidity-sensor-module-f1d233c0'},
  {id:'pir',name:'HC-SR501 PIR motion',search:'pir motion infrared hc-sr501',type:'S',arg:26,gpioCount:1,detail:'1 GPIO: OUT input',cad:'https://www.innerscene.com/tools/library/3d-parts'},
  {id:'photoresistor',name:'Photoresistor / LDR',search:'photoresistor ldr light analog sensor',type:'S',arg:32,gpioCount:1,detail:'1 GPIO: analog output',cad:'https://www.innerscene.com/tools/library/3d-parts'},
  {id:'soil',name:'Capacitive soil moisture',search:'soil moisture capacitive analog sensor',type:'S',arg:33,gpioCount:1,detail:'1 GPIO: analog output',cad:'https://www.innerscene.com/tools/library/3d-parts'},
  {id:'servo',name:'SG90 micro servo',search:'sg90 servo motor pwm actuator',type:'O',arg:13,gpioCount:1,detail:'1 GPIO: PWM signal',cad:'https://www.innerscene.com/tools/library/3d-parts'},
  {id:'relay',name:'1-channel relay module',search:'relay output module optocoupler',type:'O',arg:26,gpioCount:1,detail:'1 GPIO: IN control',cad:'https://www.innerscene.com/tools/library/3d-parts'},
  {id:'rotary',name:'Rotary encoder',search:'rotary encoder button input',type:'B',arg:14,gpioCount:3,detail:'3 GPIOs: CLK + DT + SW',cad:'https://www.innerscene.com/tools/library/3d-parts'},
  {id:'neopixel',name:'NeoPixel / WS2812 strip',search:'neopixel ws2812 rgb led strip',type:'O',arg:27,gpioCount:1,detail:'1 GPIO: data input',cad:'https://www.innerscene.com/tools/library/3d-parts'},
  {id:'microphone',name:'Analog microphone module',search:'microphone sound audio analog sensor',type:'S',arg:32,gpioCount:1,detail:'1 GPIO: analog output',cad:'https://www.innerscene.com/tools/library/3d-parts'},
];
const CATALOG_CONNECTIONS={
  hcsr04:['VCC → 5V (level-shift Echo for 3.3V ESP32)','GND → GND','TRIG → manual GPIO output','ECHO → monitored GPIO input (catalog default GPIO27)'],
  oled096:['VCC → 3.3V','GND → GND','SDA → selected I²C SDA','SCL → selected I²C SCL'],
  lcd1602:['VCC → 5V only with a 3.3V-safe I²C backpack','GND → GND','SDA → selected I²C SDA','SCL → selected I²C SCL'],
  bme280:['VIN/VCC → 3.3V','GND → GND','SDA → selected I²C SDA','SCL → selected I²C SCL','CSB/CS → 3.3V for I²C','SDO → GND (0x76) or 3.3V (0x77)'],
  mpu6050:['VCC → 3.3V','GND → GND','SDA → selected I²C SDA','SCL → selected I²C SCL','AD0 → GND for 0x68 or 3.3V for 0x69','INT → optional interrupt GPIO'],
  dht22:['VCC → 3.3V','GND → GND','DATA → monitored GPIO input','NC → leave unconnected','4.7–10kΩ pull-up from DATA → 3.3V'],
  dht11:['VCC → 3.3V','GND → GND','DATA → monitored GPIO input','4.7–10kΩ pull-up from DATA → 3.3V'],
  pir:['VCC → module-rated supply','GND → GND','OUT → monitored GPIO input'],
  photoresistor:['VCC → 3.3V through divider','GND → GND','AO → ADC GPIO (catalog default GPIO32)','DO → optional comparator GPIO'],
  soil:['VCC → 3.3V','GND → GND','AO → ADC GPIO (catalog default GPIO33)','DO → optional threshold GPIO'],
  servo:['Red/V+ → suitable 5V supply','Brown/black/GND → common GND','Orange/yellow/SIG → PWM GPIO (catalog default GPIO13)'],
  relay:['VCC → module-rated supply','GND → common GND','IN → GPIO control (catalog default GPIO26)','COM → isolated load common','NO → isolated normally-open load lead','NC → isolated normally-closed load lead; never mains in WireCheck'],
  rotary:['VCC → 3.3V','GND → GND','CLK/A → GPIO input','DT/B → second GPIO input','SW → third GPIO input with pull-up'],
  neopixel:['VDD → 5V/3.3V per strip','GND → common GND','DIN → GPIO data (catalog default GPIO27)','DOUT → next pixel/strip only','Add a level shifter and bulk capacitor for 5V strips'],
  microphone:['VCC → 3.3V','GND → GND','AO → ADC GPIO (catalog default GPIO32)','DO → optional comparator GPIO'],
};
COMPONENT_CATALOG.forEach(item=>{item.connections=CATALOG_CONNECTIONS[item.id]||[]});
function connectionText(item){return item.connections.join(' · ')}
const TYPE_CONNECTIONS={I:['VCC → 3.3V','GND → GND','SDA → selected I²C SDA','SCL → selected I²C SCL'],D:['VCC → 3.3V','GND → GND','DATA → monitored GPIO input','Pull-up → DATA to 3.3V'],S:['VCC → 3.3V','GND → GND','OUT → monitored GPIO input'],B:['VCC → 3.3V','GND → GND','SIGNAL → monitored GPIO input'],Z:['VCC → suitable supply','GND → common GND','SIGNAL → GPIO output'],O:['VCC → suitable supply','GND → common GND','SIGNAL → GPIO output']};
function topologyConnections(part){const catalog=COMPONENT_CATALOG.find(item=>item.name===part.name);return catalog?.connections||TYPE_CONNECTIONS[part.type]||TYPE_CONNECTIONS.O}
function gpioRequirement(part){const catalog=COMPONENT_CATALOG.find(item=>item.name===part.name);return Number.isInteger(catalog?.gpioCount)?catalog.gpioCount:part.type==='I'?0:1}
function gpioBudget(parts=state.parts){const reserved=new Set([state.sda,state.scl,state.vcc_sense,state.gnd_sense].filter(Number.isInteger));const available=activeBoard.pins.filter(pin=>!reserved.has(pin)).length;const required=parts.reduce((total,part)=>total+gpioRequirement(part),0);return {available,required,remaining:available-required}}

const STORAGE_KEY='wirecheck.dashboard.v1';
const MAX_CAPTURE_BYTES=2*1024*1024,MAX_CAPTURE_ROWS=100000,MAX_FIELD_CHARS=4096,MAX_FREQUENCY_HZ=100000000;
const DECIMAL=/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/;
const defaultParts=[{name:'OLED',type:'I',arg:60,state:'ok'},{name:'Buzzer',type:'Z',arg:25,state:'check'}];
const state={board:'esp32_30',sda:21,scl:22,vcc_sense:null,gnd_sense:null,parts:structuredClone(defaultParts),events:[],pair:null,pairPending:false,endurance:null,rail:null,transport:'sim',serialPort:null,serialWriter:null,serialReader:null,bridge:null,bridgeSession:null,bridgeConnectedPending:false,connected:false,lastCfg:null};
const $=id=>document.getElementById(id);
const esc=value=>String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function decimalNumber(value){if(typeof value==='boolean'||value===null||value===undefined)throw Error('Value must be a finite decimal number.');if(typeof value==='string'&&!DECIMAL.test(value.trim()))throw Error('Value must be a finite decimal number.');const n=Number(value);if(!Number.isFinite(n))throw Error('Value must be a finite decimal number.');return n}
function parseAddress(value){if(typeof value==='boolean'||value===null||value===undefined)return NaN;const raw=String(value).trim();if(/^0x[0-9a-f]+$/i.test(raw))return parseInt(raw.slice(2),16);if(/^\d+$/.test(raw))return Number(raw);return NaN}
function label(part){return part.type==='I'?`0x${part.arg.toString(16).toUpperCase()}`:`GPIO${part.arg}`}
function title(part){if(part.state==='ok')return part.type==='I'?'Responding':part.type==='Z'||part.type==='O'?'Confirmed or observed working':'Signal is working in the simulator';if(part.state==='fault')return part.type==='I'?'SDA and SCL may be swapped':'The signal evidence suggests a fault';if(part.state==='unknown')return 'No data from the board';return part.type==='Z'?'Cannot report back — press Test, then confirm the result':'Check this connection; evidence is not a proof of a specific wire.';}
function fix(part){if(part.state==='fault')return part.type==='I'?'Check SDA/SCL orientation and bus wiring.':`Check the signal path on GPIO${part.arg}, then its power and ground.`;if(part.state==='check')return part.type==='I'?'Check the device address, VCC, GND, and both data wires.':part.type==='Z'?'Press Test, then confirm what happened.':'Check the signal path and module connections.';if(part.state==='unknown')return 'Check board power and the sketch. The public site can also run in simulator-only mode.';return '';}
function isOledPart(part){return part.type==='I'&&(part.arg===0x3C||part.arg===0x3D)&&/oled|ssd1306/i.test(part.name)}
function logEvent(action,part){state.events.unshift({at:new Date().toISOString(),component:part?.name||'Project',action});if(state.events.length>100)state.events.length=100;persistLocalState()}
function crc32(text){let crc=0^(-1);for(let i=0;i<text.length;i++){crc^=text.charCodeAt(i);for(let j=0;j<8;j++)crc=(crc>>>1)^((crc&1)?0xEDB88320:0)}return (crc^(-1))>>>0}
function command(){const options=[];if(state.vcc_sense!==null)options.push(`V:${state.vcc_sense}`);if(state.gnd_sense!==null)options.push(`G:${state.gnd_sense}`);const body=options.concat(state.parts.map(p=>`${p.type}:${p.arg}`)).join(';');const id=crc32(`${state.sda} ${state.scl} ${body}`)&0x7fffffff;return {id,line:`C ${id} ${state.sda} ${state.scl}${body?` ${body}`:''}\n`}}
function loadFirmware(){if(!$('firmware-code'))return;const firmwarePath=activeBoard.family==='s3'?(state.board==='esp32_mini_s3'?'firmware/wirecheck_esp32_mini_s3/wirecheck_esp32_mini_s3.ino':'firmware/wirecheck_esp32_s3/wirecheck_esp32_s3.ino'):'firmware/wirecheck_i2c/wirecheck_i2c.ino';fetch(firmwarePath).then(r=>{if(!r.ok)throw Error('not found');return r.text()}).then(t=>{$('firmware-code').textContent=t}).catch(()=>{$('firmware-code').textContent='Firmware source could not be loaded. Use the tracked firmware source in the repository.'})}
function selectBoard(id){const next=BOARD_PROFILES[id];if(!next)throw Error('Unsupported board profile.');activeBoard=next;PINS=next.pins;SENSE_PINS=next.sensePins;state.board=id;state.sda=next.sda;state.scl=next.scl;state.vcc_sense=null;state.gnd_sense=null;state.parts=state.parts.filter(p=>p.type==='I'||PINS.includes(p.arg)).map(p=>p.type==='I'?p:{...p,state:'unknown'});validateProject(boardConfig(),state.parts);persistLocalState();render();syncHardware();setTransportNote(`${next.name} selected. ${next.warning}`);loadFirmware();return next}
function validateProject(board,parts){
  if(!board||typeof board!=='object'||Array.isArray(board))throw Error('Board configuration must be an object.');
  if(!Number.isInteger(board.sda)||!activeBoard.pins.includes(board.sda)||!Number.isInteger(board.scl)||!activeBoard.pins.includes(board.scl)||board.sda===board.scl)throw Error('SDA and SCL must be different supported GPIOs.');
  if(board.board!==undefined&&board.board!==activeBoard.id)throw Error('Project board does not match the selected board profile.');
  if(Object.keys(board).some(k=>!['board','sda','scl','vcc_sense','gnd_sense'].includes(k)))throw Error('Board configuration has unsupported fields.');
  for(const key of ['vcc_sense','gnd_sense'])if(board[key]!==undefined&&board[key]!==null&&(!Number.isInteger(board[key])||!activeBoard.sensePins.includes(board[key])))throw Error(`${key} must be GPIO32, GPIO33, or null.`);
  if(board.vcc_sense!=null&&board.vcc_sense===board.gnd_sense)throw Error('VCC and ground sense pins must be different.');
  const used=new Set([board.sda,board.scl]);
  for(const key of ['vcc_sense','gnd_sense'])if(Number.isInteger(board[key])){if(used.has(board[key]))throw Error(`${key} conflicts with another configured GPIO.`);used.add(board[key]);}
  if(!Array.isArray(parts)||parts.length>8)throw Error('At most 8 components are supported.');
  const names=new Set(),pins=new Set(used),addresses=new Set();
  for(const [i,p] of parts.entries()){
    if(!p||typeof p!=='object'||Array.isArray(p)||Object.keys(p).some(k=>!['name','type','arg','state'].includes(k))||typeof p.name!=='string'||!p.name.trim()||names.has(p.name.trim().toLowerCase()))throw Error(`Component ${i+1} needs a unique name and supported fields.`);names.add(p.name.trim().toLowerCase());
    if(!['I','D','S','B','Z','O'].includes(p.type)||!Number.isInteger(p.arg))throw Error(`Component ${i+1} has invalid fields.`);
    if(p.type==='I'){if(p.arg<1||p.arg>126||addresses.has(p.arg))throw Error(`Component ${i+1} has an invalid or duplicate I²C address.`);addresses.add(p.arg);}
    else{if(!activeBoard.pins.includes(p.arg)||pins.has(p.arg))throw Error(`Component ${i+1} uses an occupied or unsupported GPIO.`);pins.add(p.arg);}
  }
  const requiredGpios=parts.reduce((total,part)=>total+gpioRequirement(part),0),availableGpios=activeBoard.pins.filter(pin=>!used.has(pin)).length+parts.filter(part=>part.type!=='I').length;
  if(requiredGpios>availableGpios)throw Error(`Not enough free GPIO inputs for this project: ${requiredGpios} required, ${availableGpios} available.`);
  return true;
}
function boardConfig(){return {board:state.board,sda:state.sda,scl:state.scl,vcc_sense:state.vcc_sense,gnd_sense:state.gnd_sense}}
function configuredPins(){return new Set([state.sda,state.scl,state.vcc_sense,state.gnd_sense,...state.parts.filter(p=>p.type!=='I').map(p=>p.arg)].filter(Number.isInteger))}
function sendHardware(payload){
  if(!state.connected)return false;
  if(state.transport==='serial'&&state.serialWriter){
    try{
      const pending=state.serialWriter.write(new TextEncoder().encode(payload));
      if(pending&&typeof pending.catch==='function')pending.catch(async error=>{await disconnectTransport(false);setTransportNote(`USB command failed: ${error.message}`)});
      return true;
    }catch(error){void disconnectTransport(false).then(()=>setTransportNote(`USB command failed: ${error.message}`));return false}
  }
  if(state.transport==='bridge'&&state.bridge?.readyState===WebSocket.OPEN&&state.bridgeSession){
    state.bridge.send(JSON.stringify({type:'command',payload:payload.trimEnd(),session:state.bridgeSession}));
    return true;
  }
  return false;
}
function applyTelemetry(sample){if(!sample||sample.cfg!==command().id||!Array.isArray(sample.r)||sample.r.length!==state.parts.length)return;state.connected=true;state.rail=sample.rail&&typeof sample.rail==='object'?sample.rail:{vcc_mv:-1,vcc_state:'unknown',gnd_mv:-1,gnd_state:'unknown'};state.parts.forEach((p,i)=>{const previous=p.state;let next=previous;if(p.type==='I')next=sample.reversed?.includes(p.arg)?'fault':sample.found?.includes(p.arg)?'ok':'check';else if(p.type==='D')next=sample.r[i]===1?'ok':'fault';else if(p.type==='S')next=sample.r[i]>=0?'ok':'check';else if(p.type==='B')next=sample.r[i]?'check':'unknown';p.state=next;if(next!==previous&&next!=='unknown'){const event=next==='ok'?'Connection succeeded':next==='fault'?'Connection failed':'Connection needs checking';logEvent(event,p)}});if(sample.gpio_pair&&state.pairPending){state.pair=sample.gpio_pair;state.pairPending=false;const box=$('pair-result');box.className=`result ${sample.gpio_pair.result==='separate'?'success':'warning'}`;box.textContent=sample.gpio_pair.result==='separate'?`No short detected: GPIO${sample.gpio_pair.a} and GPIO${sample.gpio_pair.b} (${sample.gpio_pair.agreement}% agreement). This is weak-pull screening only.`:`Likely connected/shorted or inconclusive: GPIO${sample.gpio_pair.a} and GPIO${sample.gpio_pair.b} (${sample.gpio_pair.agreement}% agreement).`;}renderLive();renderTopology()}
function handleHardwareLine(line){try{const sample=JSON.parse(line);applyTelemetry(sample)}catch{}}
async function serialReadLoop(){
  let buffer='';
  const port=state.serialPort;
  try{
    while(port?.readable&&state.serialPort===port){
      const reader=port.readable.getReader();
      state.serialReader=reader;
      try{
        while(true){
          const {value,done}=await reader.read();
          if(done||state.serialPort!==port)break;
          buffer+=new TextDecoder().decode(value);
          if(buffer.length>65536)buffer=buffer.slice(-65536);
          const lines=buffer.split(/\r?\n/);
          buffer=lines.pop();
          lines.filter(Boolean).forEach(handleHardwareLine);
        }
      }finally{
        if(state.serialReader===reader)state.serialReader=null;
        try{reader.releaseLock()}catch{}
      }
    }
  }catch(error){
    if(state.serialPort===port){await disconnectTransport(false);setTransportNote(`USB disconnected: ${error.message}`)}
  }
}
async function connectSerial(){if(!('serial' in navigator)){setTransportNote('Web Serial needs a supported Chromium desktop browser over HTTPS.');return}try{const port=await navigator.serial.requestPort();await port.open({baudRate:115200});state.serialPort=port;state.serialWriter=port.writable.getWriter();$('disconnect-transport').hidden=false;$('connect-transport').hidden=true;state.transport='serial';state.connected=true;setTransportNote('USB connected. Commands stay in this browser.');serialReadLoop();setTimeout(syncHardware,100)}catch(e){await disconnectTransport(false);setTransportNote(`USB connection not opened: ${e.message}`)}}
function connectBridge(){
  const ip=$('wifi-ip').value.trim();
  if(!ip){setTransportNote('Enter the ESP32 IP address first.');return}
  const socket=new WebSocket('ws://127.0.0.1:8765');
  state.bridge=socket;
  state.connected=false;
  state.bridgeConnectedPending=false;
  socket.onopen=()=>{if(state.bridge===socket)setTransportNote('Waiting for local bridge session…')};
  socket.onmessage=event=>{
    if(state.bridge!==socket)return;
    try{
      const message=JSON.parse(event.data);
      if(message.type==='ready'){
        if(typeof message.session!=='string'||message.session.length<16)throw Error('Bridge did not provide a valid session token.');
        state.bridgeSession=message.session;
        state.bridgeConnectedPending=true;
        socket.send(JSON.stringify({type:'connect',ip,session:state.bridgeSession}));
        setTransportNote('Authenticating selected ESP32 with the local bridge…');
        return;
      }
      if(message.type==='connected'&&state.bridgeConnectedPending&&message.host===ip){
        state.connected=true;
        state.bridgeConnectedPending=false;
        $('disconnect-transport').hidden=false;
        $('connect-transport').hidden=true;
        setTransportNote('Wi-Fi bridge connected. UDP commands remain HMAC-authenticated.');
        syncHardware();
        return;
      }
      if(message.type==='line'){handleHardwareLine(message.line);return}
      if(message.type==='error')void disconnectTransport(false).then(()=>setTransportNote(message.message));
    }catch(error){
      void disconnectTransport(false).then(()=>setTransportNote(`Invalid bridge response: ${error.message}`));
    }
  };
  socket.onerror=()=>{
    if(state.bridge!==socket)return;
    void disconnectTransport(false).then(()=>setTransportNote('Wi-Fi bridge unavailable. Start the local bridge with its secret configured.'));
  };
  socket.onclose=()=>{
    if(state.bridge!==socket)return;
    void disconnectTransport(false).then(()=>setTransportNote('Wi-Fi bridge disconnected.'));
  };
}
function syncHardware(){if(state.transport!=='sim'&&state.connected){try{validateProject(boardConfig(),state.parts);sendHardware(command().line)}catch(e){setTransportNote(`Configuration rejected: ${e.message}`)}}}
function setTransportNote(text){const note=$('transport-note');if(note)note.textContent=text}
function setOptions(select,values,current,labelFn){if(!select)return;const allowed=Array.from(values);if(current!==null&&current!==undefined&&!allowed.includes(current))allowed.push(current);select.innerHTML=allowed.map(v=>`<option value="${v===null?'':v}">${esc(labelFn(v))}</option>`).join('');select.value=current===null||current===undefined?'':String(current)}
function renderCatalog(query=''){const host=$('component-catalog');if(!host)return;const needle=String(query).trim().toLowerCase();const matches=COMPONENT_CATALOG.filter(item=>!needle||`${item.name} ${item.search}`.toLowerCase().includes(needle)).slice(0,8);host.innerHTML=matches.length?matches.map(item=>`<button type="button" class="catalog-item" data-catalog="${item.id}"><strong>${esc(item.name)}</strong><span>${esc(item.detail)}</span><small class="catalog-connections"><b>Connections:</b> ${esc(connectionText(item))}</small></button>`).join(''):'<p class="catalog-empty">No matching module. Try a broader search or use the manual fields below.</p>';document.querySelectorAll('[data-catalog]').forEach(button=>button.onclick=()=>{const item=COMPONENT_CATALOG.find(candidate=>candidate.id===button.dataset.catalog);if(!item)return;$('component-type').value=item.type;$('component-name').value=item.name;$('component-arg').value=item.type==='I'?`0x${item.arg.toString(16)}`:String(item.arg);$('component-arg-label').firstChild.textContent=item.type==='I'?'Address (hex)':'Signal GPIO';if($('component-connection-help'))$('component-connection-help').innerHTML=`<b>Relevant connections</b><br>${item.connections.map(connection=>`<span>${esc(connection)}</span>`).join('<br>')}`;$('form-error').hidden=true;$('component-name').focus()})}
function syncPinSelectors(){const componentPins=state.parts.filter(p=>p.type!=='I').map(p=>p.arg),sdaOptions=PINS.filter(p=>p===state.sda||(!componentPins.includes(p)&&![state.vcc_sense,state.gnd_sense].includes(p))),sclOptions=PINS.filter(p=>p===state.scl||(!componentPins.includes(p)&&![state.vcc_sense,state.gnd_sense].includes(p)&&p!==state.sda));setOptions($('sda'),sdaOptions,state.sda,String);setOptions($('scl'),sclOptions,state.scl,String);const occupied=new Set([state.sda,state.scl,...componentPins]);const vccOptions=[null,...SENSE_PINS.filter(p=>p===state.vcc_sense||(!occupied.has(p)&&p!==state.gnd_sense))],gndOptions=[null,...SENSE_PINS.filter(p=>p===state.gnd_sense||(!occupied.has(p)&&p!==state.vcc_sense))];setOptions($('vcc-sense'),vccOptions,state.vcc_sense,p=>p===null?'Not configured':`GPIO${p}`);setOptions($('gnd-sense'),gndOptions,state.gnd_sense,p=>p===null?'Not configured':`GPIO${p}`)}
function renderComponents(){if($('component-count'))$('component-count').textContent=`${state.parts.length} / 8`;const budget=gpioBudget();if($('gpio-budget')){$('gpio-budget').textContent=`GPIO budget: ${budget.required} needed · ${Math.max(0,budget.remaining)} free`;$('gpio-budget').className=budget.remaining<0?'gpio-budget is-over':'gpio-budget'}if($('component-list'))$('component-list').innerHTML=state.parts.map((p,i)=>`<div class="component-row"><div class="component-name"><b>${esc(p.name)}</b><div class="component-meta">${TYPE_NAMES[p.type]} · ${label(p)} · ${gpioRequirement(p)} GPIO${gpioRequirement(p)===1?'':'s'}</div></div><button class="remove" data-remove="${i}" aria-label="Remove ${esc(p.name)}">×</button></div>`).join('')||'<p class="sidebar-note">No components configured.</p>';document.querySelectorAll('[data-remove]').forEach(b=>b.onclick=()=>{const p=state.parts.splice(+b.dataset.remove,1)[0];logEvent('Removed',p);render();syncHardware()});syncPinSelectors();const free=PINS.filter(p=>!configuredPins().has(p));setOptions($('pair-a'),free,free.includes(+$('pair-a').value)?+$('pair-a').value:free[0],String);const a=+$('pair-a').value;setOptions($('pair-b'),free.filter(p=>p!==a),free.find(p=>p!==a),String);if($('pair-test'))$('pair-test').disabled=free.length<2}
function renderLive(){const counts={ok:0,fault:0,check:0,unknown:0};state.parts.forEach(p=>counts[p.state]++);if($('readiness-summary')){const next=state.parts.find(p=>p.state==='fault'||p.state==='check'||p.state==='unknown');const summary=counts.fault?{kind:'is-fault',title:`${counts.fault} component${counts.fault===1?'':'s'} reported a fault`,body:'Review the red diagnostic card and check the suggested wiring path.',action:'View diagnostics'}:counts.check?{kind:'is-alert',title:`${counts.check} component${counts.check===1?'':'s'} need your check`,body:`Start with ${next.name}: ${title(next)}`,action:next.type==='Z'?'Test buzzer':'Review card'}:counts.unknown?{kind:'is-alert',title:`${counts.unknown} component${counts.unknown===1?'':'s'} have no confirmed evidence`,body:'Connect hardware or configure a component before drawing a conclusion.',action:'Configure project'}:{kind:'is-good',title:'All configured components are working',body:'The current result is diagnostic evidence, not proof of every physical connection.',action:'Review report'};$('readiness-summary').className=`readiness-summary ${summary.kind}`;$('readiness-summary').innerHTML=`<div class="readiness-copy"><strong>${summary.title}</strong><span>${esc(summary.body)}</span></div><div class="readiness-action"><button type="button" class="primary" data-summary-action>${summary.action}</button></div>`;const action=document.querySelectorAll('[data-summary-action]')[0];if(action)action.onclick=()=>{if(next?.type==='Z'&&next.state==='check')document.querySelectorAll('[data-action="test"]')[0]?.focus();else if(summary.action==='Configure project')$('configure-toggle')?.click();else document.querySelectorAll('.diagnostic-card')[0]?.scrollIntoView?.({behavior:'smooth',block:'start'})}}if($('metrics')){$('metrics').innerHTML=[['ok','Working'],['fault','Faulty'],['check','Need your check'],['unknown','Not known']].map(([k,v])=>`<div class="metric ${k}"><div class="metric-label">${v}</div><div class="metric-value">${counts[k]}</div></div>`).join('');const rail=state.rail,vccState=state.vcc_sense===null?'unknown':rail?.vcc_state||'unknown',gndState=state.gnd_sense===null?'unknown':rail?.gnd_state||'unknown',vccValue=state.vcc_sense!==null&&Number.isInteger(rail?.vcc_mv)&&rail.vcc_mv>=0?` ${rail.vcc_mv} mV`:'';$('metrics').innerHTML+=`<div class="metric rail"><div class="metric-label">Rail evidence</div><div class="metric-value">VCC ${esc(vccState)}${vccValue} · Ground path ${esc(gndState)}</div></div>`}if($('wiring-map'))$('wiring-map').innerHTML=state.parts.map(p=>`<div class="wire-row"><div class="wire-name">${esc(p.name)}</div><div class="wire-line ${p.state}" aria-hidden="true"></div><div class="wire-label">${label(p)} · ${p.state==='ok'?'OK':p.state==='fault'?'FAULT':p.state==='check'?'check':'not known'}</div></div>`).join('')||'<div class="empty-state"><strong>No components configured yet.</strong><br>Add a component in Configure project to see its diagnostic path.</div>';if($('diagnostic-cards'))$('diagnostic-cards').innerHTML=state.parts.map((p,i)=>`<article class="diagnostic-card"><div class="card-title"><h3>${esc(p.name)} <span class="muted">· ${label(p)}</span></h3><span class="state-pill ${p.state}">${p.state==='ok'?'OK':p.state==='fault'?'FAULT':p.state==='check'?'CHECK':'UNKNOWN'}</span></div><p>${esc(title(p))}</p>${fix(p)?`<p class="wire-evidence">${esc(fix(p))}</p>`:''}${p.type==='I'?`<div class="wire-evidence">Measured rail evidence: VCC ${esc(state.vcc_sense===null?'unknown':state.rail?.vcc_state||'unknown')} · ground path ${esc(state.gnd_sense===null?'unknown':state.rail?.gnd_state||'unknown')}. I²C response is bus-interface evidence only; it does not prove supply quality, ground resistance, or an individual jumper.</div>`:''}${p.type==='Z'?`<div class="card-buttons"><button data-action="test" data-index="${i}">Test buzzer</button><button data-action="confirm" data-value="ok" data-index="${i}">It worked</button><button data-action="confirm" data-value="check" data-index="${i}">Nothing happened</button></div>`:isOledPart(p)?`<div class="card-buttons"><button data-action="test" data-index="${i}">Test OLED pattern</button><button data-action="confirm" data-value="ok" data-index="${i}">Display worked</button><button data-action="confirm" data-value="check" data-index="${i}">Display failed</button></div>`:p.type==='O'?`<div class="card-buttons"><button data-action="confirm" data-value="ok" data-index="${i}">I checked it; it worked</button><button data-action="confirm" data-value="check" data-index="${i}">I checked it; it did not work</button></div>`:''}</article>`).join('')||'<div class="empty-state">Add a component to start diagnosis.</div>';document.querySelectorAll('[data-action]').forEach(b=>b.onclick=()=>{const p=state.parts[+b.dataset.index];if(b.dataset.action==='test'){if(state.transport!=='sim'&&state.connected)sendHardware(`T ${b.dataset.index}\n`);p.state='check';logEvent(isOledPart(p)?'OLED test requested':'Tested',p)}else{p.state=b.dataset.value;logEvent(b.dataset.value==='ok'?'Connection succeeded':'Connection failed',p)}render();syncHardware()})}
function updateTopologyEngine(){if(typeof window!=='undefined'&&window.WireCheck3D){const topologyPins={sda:state.sda,scl:state.scl,vcc_sense:state.vcc_sense,gnd_sense:state.gnd_sense};Object.defineProperties(topologyPins,{board:{value:state.board},headers:{value:activeBoard.headers}});window.WireCheck3D.update(state.parts.map(part=>({...part,connections:topologyConnections(part)})),topologyPins)}}
function renderTopology(){const stage=$('topology-stage');if(!stage)return;const width=stage.clientWidth||1000,height=stage.clientHeight||570,compact=width<=640;const positions=state.parts.map((p,i)=>{if(!compact)return {x:i%2?width-165:10,y:62+Math.floor(i/2)*112};const row=Math.floor(i%4/2),top=i<4?16+row*68:height-148+row*68;return {x:i%2?width-163:8,y:top}});$('topology-components').innerHTML=state.parts.map((p,i)=>{const q=positions[i],status=p.state==='ok'?'OK':p.state==='fault'?'FAULT':p.state==='check'?'CHECK':'UNKNOWN';return `<div class="topology-component ${p.state}" data-topology-index="${i}" title="${esc(p.name)}: ${status}. Evidence only; not a physical wire measurement." style="left:${q.x}px;top:${q.y}px"><span class="topology-status">${status}</span>${esc(p.name)}<small>${TYPE_NAMES[p.type]} · ${label(p)}</small></div>`}).join('');if($('topology-accessible-list'))$('topology-accessible-list').textContent=state.parts.length?`3D component status: ${state.parts.map(p=>`${p.name}, ${p.state}, ${label(p)}`).join('; ')}.`:'No components configured in the 3D view.';updateTopologyEngine()}
function renderHistory(){if(!state.events.length){$('history-table').innerHTML='<p class="muted">No saved events. Events stay on this device and are not uploaded.</p>';return}$('history-table').innerHTML=`<div class="table-wrap"><table class="history-table"><thead><tr><th>Time</th><th>Component</th><th>Event</th></tr></thead><tbody>${state.events.map(e=>`<tr><td>${esc(e.at)}</td><td>${esc(e.component)}</td><td>${esc(e.action)}</td></tr>`).join('')}</tbody></table></div>`}
function render(){if($('board-profile'))$('board-profile').value=state.board;if($('board-warning'))$('board-warning').textContent=activeBoard.warning;if($('firmware-board-note'))$('firmware-board-note').textContent=`Selected board firmware: ${activeBoard.name}`;renderComponents();renderLive();renderTopology();renderHistory()}
function download(name,data,type='text/plain'){const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([data],{type}));a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),500)}
function csvParse(text){
  const rows=[];let row=[],field='',quoted=false,afterQuote=false;
  for(let i=0;i<text.length;i++){
    const c=text[i];
    if(quoted){
      if(c==='"'){if(text[i+1]==='"'){field+='"';i++}else{quoted=false;afterQuote=true}}
      else field+=c;
    }else if(afterQuote){
      if(c===','){row.push(field);field='';afterQuote=false}
      else if(c==='\n'||c==='\r'){if(c==='\r'&&text[i+1]==='\n')i++;row.push(field);if(!row.some(v=>v.trim()))throw Error('Capture contains an empty CSV row.');rows.push(row);row=[];field='';afterQuote=false}
      else throw Error('Malformed CSV: unexpected text after a quoted field.');
    }else if(c==='"'){
      if(field.length)throw Error('Malformed CSV: quote inside an unquoted field.');quoted=true;
    }else if(c===','){row.push(field);field=''}
    else if(c==='\n'||c==='\r'){
      if(c==='\r'&&text[i+1]==='\n')i++;row.push(field);
      if(row.some(v=>v.trim()))rows.push(row);else if(i<text.length-1)throw Error('Capture contains an empty CSV row.');
      row=[];field='';
    }else field+=c;
    if(field.length>MAX_FIELD_CHARS)throw Error('Capture field is too large.');
    if(rows.length>MAX_CAPTURE_ROWS)throw Error('Capture contains too many rows.');
  }
  if(quoted)throw Error('Malformed CSV: unclosed quoted field.');
  if(field.length||row.length){row.push(field);if(row.some(v=>v.trim()))rows.push(row)}
  if(!rows.length)throw Error('Capture is empty.');
  const headers=rows.shift().map(v=>v.trim().toLowerCase());
  if(!headers.length||headers.some(h=>!h||h.length>MAX_FIELD_CHARS)||new Set(headers).size!==headers.length)throw Error('CSV needs unique, non-empty, bounded column names.');
  return rows.map((values,i)=>{if(values.length!==headers.length)throw Error(`CSV row ${i+2} has the wrong number of columns.`);return Object.fromEntries(headers.map((h,j)=>[h,values[j]]))});
}
function parseLogicCapture(text){
  if(typeof text!=='string')text=String(text);
  if(new TextEncoder().encode(text).length>MAX_CAPTURE_BYTES)throw Error('Capture exceeds 2 MiB.');
  text=text.replace(/^\uFEFF/,'');if(!text.trim())throw Error('Capture is empty.');
  let rows;try{const obj=JSON.parse(text);rows=Array.isArray(obj)?obj:obj?.transactions??obj?.samples??obj?.data}catch{rows=csvParse(text)}
  if(!Array.isArray(rows)||!rows.length)throw Error('Capture needs transaction or sample rows.');
  if(rows.length>MAX_CAPTURE_ROWS)throw Error('Capture contains too many rows.');
  let lastTimestamp=-Infinity;
  return rows.map((raw,index)=>{
    if(!raw||typeof raw!=='object'||Array.isArray(raw)||!Object.keys(raw).length)throw Error(`Capture row ${index+1} must be a non-empty object.`);
    const r={};for(const [k,v] of Object.entries(raw)){const key=String(k).trim().toLowerCase();if(!key||Object.hasOwn(r,key))throw Error(`Capture row ${index+1} has duplicate or empty field names.`);if(key.length>MAX_FIELD_CHARS||String(v).length>MAX_FIELD_CHARS)throw Error(`Capture row ${index+1} contains an oversized field.`);if(!['timestamp','time','t','address','direction','ack','acked','frequency_hz','sda','scl','note'].includes(key))throw Error(`Capture row ${index+1} has unsupported field ${key}.`);r[key]=v}
    const time=r.timestamp??r.time??r.t;if(time===undefined||time===null||String(time).trim()===''||typeof time==='boolean')throw Error(`Capture row ${index+1} needs a numeric timestamp.`);
    const timestamp=decimalNumber(time);if(timestamp<0)throw Error(`Capture row ${index+1} timestamp must be finite and non-negative.`);if(timestamp<lastTimestamp)throw Error(`Capture row ${index+1} timestamp goes backwards.`);lastTimestamp=timestamp;
    const hasAddress=r.address!==undefined&&r.address!==null&&String(r.address).trim()!=='';
    const hasSda=r.sda!==undefined&&r.sda!==null&&String(r.sda).trim()!=='';
    const hasScl=r.scl!==undefined&&r.scl!==null&&String(r.scl).trim()!=='';const out={timestamp};
    if(hasAddress){const value=String(r.address).trim();let address;if(/^0x[0-9a-f]+$/i.test(value))address=parseInt(value.slice(2),16);else if(/^\d+$/.test(value))address=Number(value);else address=NaN;
      if(!Number.isInteger(address)||address<1||address>126)throw Error(`Capture row ${index+1} address is outside 0x01..0x7E.`);
      const direction=String(r.direction??'').trim().toLowerCase();if(!['r','read','w','write'].includes(direction))throw Error(`Capture row ${index+1} direction must be read or write.`);
      const ackValue=r.ack??r.acked;if(ackValue===undefined||ackValue===null||String(ackValue).trim()==='')throw Error(`Capture row ${index+1} needs an ACK/NACK value.`);
      const ackText=typeof ackValue==='boolean'?String(ackValue):String(ackValue).trim().toLowerCase();if(!['1','true','yes','ack','acked','0','false','no','nack','nacked'].includes(ackText))throw Error(`Capture row ${index+1} ACK must be true/false or ACK/NACK.`);
      out.address=address;out.direction=['r','read'].includes(direction)?'read':'write';out.ack=['1','true','yes','ack','acked'].includes(ackText);
      if(r.frequency_hz!==undefined&&r.frequency_hz!==null&&String(r.frequency_hz).trim()!==''){const f=decimalNumber(r.frequency_hz);if(!Number.isFinite(f)||f<=0||f>MAX_FREQUENCY_HZ)throw Error(`Capture row ${index+1} frequency_hz is invalid.`);out.frequency_hz=f}}
    if(hasSda!==hasScl)throw Error(`Capture row ${index+1} must include both SDA and SCL.`);
    if(hasSda){for(const pin of ['sda','scl']){const v=String(r[pin]).trim().toLowerCase();if(['1','high','true','on'].includes(v))out[pin]=1;else if(['0','low','false','off'].includes(v))out[pin]=0;else throw Error(`Capture row ${index+1} ${pin.toUpperCase()} must be 0 or 1.`)}}
    if(!hasAddress&&!hasSda)throw Error(`Capture row ${index+1} must contain a decoded transaction or SDA/SCL samples.`);
    return out
  });
}
function analyzeLogicCapture(text){const rows=parseLogicCapture(text),tx=rows.filter(r=>Number.isInteger(r.address)),samples=rows.filter(r=>Number.isInteger(r.sda)&&Number.isInteger(r.scl)),counts=new Map();tx.forEach(r=>counts.set(r.address,(counts.get(r.address)||0)+1));const expected=state.parts.filter(p=>p.type==='I').map(p=>p.arg),addresses=[...counts.keys()].sort((a,b)=>a-b),nacked=tx.filter(r=>!r.ack).length,missing=expected.filter(a=>!counts.has(a)),unexpected=expected.length?addresses.filter(a=>!expected.includes(a)):[],freq=tx.map(r=>r.frequency_hz).filter(Number.isFinite);const line={idle_high:null,transitions:null,sda_transitions:null,scl_transitions:null,sda_stuck_low:null,scl_stuck_low:null,sda_static_high:null,scl_static_high:null,start_like_estimate:null,stop_like_estimate:null,estimated_clock_hz:null,sample_count:samples.length};if(samples.length){line.idle_high=samples[0].sda===1&&samples[0].scl===1;line.sda_stuck_low=samples.every(r=>r.sda===0);line.scl_stuck_low=samples.every(r=>r.scl===0);line.sda_static_high=samples.every(r=>r.sda===1);line.scl_static_high=samples.every(r=>r.scl===1)}if(samples.length>1){const edges=samples.slice(1).map((b,i)=>[samples[i],b]);line.sda_transitions=edges.filter(([a,b])=>a.sda!==b.sda).length;line.scl_transitions=edges.filter(([a,b])=>a.scl!==b.scl).length;line.transitions=edges.filter(([a,b])=>a.sda!==b.sda||a.scl!==b.scl).length;line.start_like_estimate=edges.filter(([a,b])=>a.sda===1&&b.sda===0&&a.scl===1&&b.scl===1).length;line.stop_like_estimate=edges.filter(([a,b])=>a.sda===0&&b.sda===1&&a.scl===1&&b.scl===1).length;line.capture_duration_s=samples.at(-1).timestamp-samples[0].timestamp;if(line.capture_duration_s>0&&line.scl_transitions>=2)line.estimated_clock_hz=line.scl_transitions/(2*line.capture_duration_s)}const stateName=tx.length?(nacked===tx.length?'fault':nacked||missing.length?'check':'ok'):(line.sda_stuck_low||line.scl_stuck_low?'fault':'unknown');let explanation=line.sda_stuck_low?'SDA stayed LOW throughout the sampled capture. Check a stuck device, short, or pull-up.':line.scl_stuck_low?'SCL stayed LOW throughout the sampled capture. Check a stuck device, short, or clock stretching.':missing.length?'The analyzer observed traffic, but an expected address did not appear.':nacked?`The analyzer observed ${nacked} NACK response(s); check address, power, ground, and module wiring.`:stateName==='ok'?'Decoded transactions and ACKs provide bus-interface evidence at the probe point; they do not prove VCC, GND, or a particular physical jumper.':'The capture does not contain enough decoded evidence for a confident conclusion.';return {state:stateName,transactions:tx.length,addresses,acked:tx.length-nacked,nacked,missing,unexpected,average_frequency_hz:freq.length?freq.reduce((a,b)=>a+b,0)/freq.length:null,line,explanation}}
function artifact(){return {format:'wirecheck.project',version:1,board:{board:state.board,sda:state.sda,scl:state.scl,...(state.vcc_sense===null?{}:{vcc_sense:state.vcc_sense}),...(state.gnd_sense===null?{}:{gnd_sense:state.gnd_sense})},components:state.parts.map(p=>p.type==='I'?{name:p.name,kind:'i2c',address:`0x${p.arg.toString(16)}`}:{name:p.name,kind:{D:'dht',S:'sensor',B:'button',Z:'buzzer',O:'led_or_relay'}[p.type],gpio:p.arg})}}
function parseProjectArtifact(text){
  let obj;try{obj=JSON.parse(text)}catch{const blocks=[...text.matchAll(/```(?:json|wirecheck)\s*\n([\s\S]*?)\n```/gi)];if(blocks.length!==1)throw Error('Import must be JSON or contain exactly one fenced JSON object.');obj=JSON.parse(blocks[0][1])}
  if(!obj||typeof obj!=='object'||Array.isArray(obj)||Object.keys(obj).some(k=>!['format','version','board','components'].includes(k))||obj.format!=='wirecheck.project'||!(obj.version===1||obj.version===2)||!obj.board||!Array.isArray(obj.components))throw Error('Unsupported or malformed wirecheck.project v1.');
  const board=obj.board;if(board.board!==undefined&&board.board!==activeBoard.id)throw Error('Project board does not match the selected board profile.');
  if(Object.keys(board).some(k=>!['board','sda','scl','vcc_sense','gnd_sense'].includes(k)))throw Error('Board configuration has unsupported fields.');
  const kinds={i2c:'I',dht:'D',sensor:'S',button:'B',buzzer:'Z',led_or_relay:'O'};
  const parts=obj.components.map(c=>{if(!c||typeof c!=='object'||Array.isArray(c)||typeof c.kind!=='string')throw Error('Component is malformed.');const type=kinds[c.kind],allowed=type==='I'?['name','kind','address']:['name','kind','gpio'];if(!type||Object.keys(c).some(k=>!allowed.includes(k))||Object.keys(c).length!==allowed.length)throw Error('Component fields do not match the project schema.');return {name:c.name,type,arg:type==='I'?parseAddress(c.address):c.gpio,state:'unknown'}});
  if(board.board)selectBoard(board.board);validateProject({...board,board:activeBoard.id},parts);return {board:{...board,board:activeBoard.id},parts};
}
function csvCell(value){return `"${String(value).replaceAll('"','""')}"`}
function pinout(format){const used={[state.sda]:'I²C SDA',[state.scl]:'I²C SCL'};if(state.vcc_sense!==null)used[state.vcc_sense]='VCC ADC sense';if(state.gnd_sense!==null)used[state.gnd_sense]='Ground ADC sense';state.parts.filter(p=>p.type!=='I').forEach(p=>used[p.arg]=`${p.name} (${TYPE_NAMES[p.type]})`);const rows=PINS.map(g=>({gpio:g,header:activeBoard.headers[g]??'',role:used[g]||'free supported GPIO',configured:Boolean(used[g])}));if(format==='json')return JSON.stringify({board:state.board,board_name:activeBoard.name,sda:state.sda,scl:state.scl,vcc_sense:state.vcc_sense,gnd_sense:state.gnd_sense,pins:rows},null,2);if(format==='csv')return 'gpio,header,role,configured\n'+rows.map(r=>`${r.gpio},${csvCell(r.header)},${csvCell(r.role)},${r.configured}`).join('\n');return `# WireCheck GPIO pinout\n\nBoard: ${activeBoard.name} (${activeBoard.id})\n\n| GPIO | Header | Role | Configured |\n|---:|---|---|:---:|\n`+rows.map(r=>`| ${r.gpio} | ${r.header||'—'} | ${r.role} | ${r.configured?'yes':'no'} |`).join('\n')+`\n\nI²C SDA: GPIO${state.sda}\nI²C SCL: GPIO${state.scl}\nVCC ADC sense: ${state.vcc_sense===null?'not configured':`GPIO${state.vcc_sense}`}\nGround ADC sense: ${state.gnd_sense===null?'not configured':`GPIO${state.gnd_sense}`}`}

function readLocalState(){try{const raw=globalThis.localStorage?.getItem(STORAGE_KEY);if(!raw||raw.length>262144)return;const saved=JSON.parse(raw);if(!saved||Object.keys(saved).some(k=>!['schema','board','parts','events'].includes(k))||!(saved.schema===1||saved.schema===2)||!saved.board||!Array.isArray(saved.parts)||!Array.isArray(saved.events))return;if(saved.board.board&&BOARD_PROFILES[saved.board.board]){activeBoard=BOARD_PROFILES[saved.board.board];PINS=activeBoard.pins;SENSE_PINS=activeBoard.sensePins}validateProject(saved.board,saved.parts);if(saved.events.length>100||saved.events.some(e=>!e||typeof e!=='object'||Array.isArray(e)||Object.keys(e).some(k=>!['at','component','action'].includes(k))||typeof e.at!=='string'||e.at.length>64||typeof e.component!=='string'||e.component.length>80||typeof e.action!=='string'||e.action.length>120))return;Object.assign(state,{board:saved.board.board||'esp32_30',sda:saved.board.sda,scl:saved.board.scl,vcc_sense:saved.board.vcc_sense??null,gnd_sense:saved.board.gnd_sense??null,parts:saved.parts.map(p=>({name:p.name,type:p.type,arg:p.arg,state:['ok','fault','check','unknown'].includes(p.state)?p.state:'unknown'})),events:saved.events.map(e=>({at:e.at,component:e.component,action:e.action}))})}catch{}}
function persistLocalState(){try{const parts=state.parts.map(p=>({name:String(p.name).slice(0,80),type:p.type,arg:p.arg,state:['ok','fault','check','unknown'].includes(p.state)?p.state:'unknown'})),events=state.events.slice(0,100).filter(e=>e&&typeof e==='object').map(e=>({at:String(e.at).slice(0,64),component:String(e.component).slice(0,80),action:String(e.action).slice(0,120)}));globalThis.localStorage?.setItem(STORAGE_KEY,JSON.stringify({schema:1,board:boardConfig(),parts,events}))}catch{}}
function clearSavedData(){try{globalThis.localStorage?.removeItem(STORAGE_KEY)}catch{}Object.assign(state,{board:'esp32_30',sda:21,scl:22,vcc_sense:null,gnd_sense:null,parts:structuredClone(defaultParts),events:[],rail:null,pair:null,pairPending:false});render();syncHardware();setTransportNote('Saved project and history cleared on this device.')}
function formatCaptureResult(result){const addrs=result.addresses.map(a=>`0x${a.toString(16).toUpperCase()}`).join(', ')||'none';const missed=result.missing.length?result.missing.map(a=>`0x${a.toString(16).toUpperCase()}`).join(', '):'none';const extra=result.unexpected.length?result.unexpected.map(a=>`0x${a.toString(16).toUpperCase()}`).join(', '):'none';const line=result.line;const extras=line.sample_count?` Sampled ${line.sample_count} points; SDA transitions ${line.sda_transitions}, SCL transitions ${line.scl_transitions}; START-like ${line.start_like_estimate}, STOP-like ${line.stop_like_estimate}; estimated SCL rate ${line.estimated_clock_hz?`${line.estimated_clock_hz.toFixed(1)} Hz`:'not available'} (estimate).`:'';return `${result.state.toUpperCase()}: ${result.transactions} decoded transaction(s), ${result.acked} ACK, ${result.nacked} NACK; observed addresses ${addrs}; missing expected ${missed}; unexpected ${extra}.${result.average_frequency_hz?` Average decoded frequency ${result.average_frequency_hz.toFixed(0)} Hz.`:''}${extras} ${result.explanation} Bus activity does not measure VCC or ground resistance, or prove an individual jumper.`}
async function disconnectTransport(updateNote=true){
  const reader=state.serialReader,writer=state.serialWriter,port=state.serialPort,socket=state.bridge;
  const hadHardwareSession=Boolean(state.connected||state.bridgeConnectedPending||reader||writer||port||socket);
  state.connected=false;
  state.bridgeConnectedPending=false;
  state.bridgeSession=null;
  state.serialReader=null;
  state.serialWriter=null;
  state.serialPort=null;
  state.bridge=null;
  if(hadHardwareSession){
    state.parts.forEach(part=>{part.state='unknown'});
    state.rail=null;
    state.pair=null;
    state.pairPending=false;
    persistLocalState();
    render();
    const pairResult=$('pair-result');
    if(pairResult){pairResult.className='result';pairResult.textContent='No recent GPIO-pair evidence.'}
  }
  try{if(reader)await reader.cancel()}catch{}
  try{if(writer)writer.releaseLock()}catch{}
  try{if(port)await port.close()}catch{}
  try{if(socket)socket.close()}catch{}
  if($('disconnect-transport'))$('disconnect-transport').hidden=true;
  if($('connect-transport'))$('connect-transport').hidden=state.transport==='sim';
  if(updateNote)setTransportNote('Disconnected.');
}
function setTab(tab){document.querySelectorAll('.tab').forEach(t=>{const active=t===tab;t.classList.toggle('active',active);t.setAttribute('aria-selected',String(active));t.tabIndex=active?0:-1});document.querySelectorAll('.panel').forEach(p=>{const active=p.id===tab.dataset.tab;p.classList.toggle('active',active);p.hidden=!active});if(tab.dataset.tab==='topology'){renderTopology();if(window.WireCheck3D)window.WireCheck3D.mount($('topology-stage'))}if(typeof document!=='undefined')document.title=`${tab.textContent.trim().replace(/\s+/g,' ')} · WireCheck`}
function bind(){
  $('transport').onchange=async e=>{await disconnectTransport(false);state.transport=e.target.value;$('wifi-ip-wrap').hidden=state.transport!=='bridge';$('connect-transport').textContent=state.transport==='sim'?'Simulator active':'Connect';$('connect-transport').hidden=state.transport==='sim';$('connect-transport').disabled=state.transport==='sim';setTransportNote(state.transport==='sim'?'Simulator readings do not come from real hardware.':state.transport==='serial'?'Click Connect, then choose the ESP32 USB port.':'Run tools/wirecheck_web_bridge.py locally, enter the ESP32 IP, then click Connect.')};
  $('disconnect-transport').onclick=()=>disconnectTransport();$('connect-transport').onclick=()=>{if(state.transport==='serial')connectSerial();else if(state.transport==='bridge')connectBridge();else{state.connected=false;setTransportNote('Simulator readings do not come from real hardware.')}};
  const setConfigOpen=open=>{document.body?.classList.toggle('config-open',open);$('sidebar')?.classList.toggle('is-open',open);$('configure-toggle')?.setAttribute('aria-expanded',String(open));if(open)$('transport')?.focus()};$('configure-toggle')?.addEventListener('click',()=>setConfigOpen(!$('sidebar')?.classList.contains('is-open')));$('configure-close')?.addEventListener('click',()=>setConfigOpen(false));
  document.querySelectorAll('.tab').forEach(tab=>{tab.onclick=()=>setTab(tab);tab.onkeydown=e=>{const tabs=Array.from(document.querySelectorAll('.tab')),i=tabs.indexOf(tab);let next;if(e.key==='ArrowRight')next=tabs[(i+1)%tabs.length];else if(e.key==='ArrowLeft')next=tabs[(i+tabs.length-1)%tabs.length];else if(e.key==='Home')next=tabs[0];else if(e.key==='End')next=tabs.at(-1);if(next){e.preventDefault();setTab(next);next.focus()}}});if(typeof window!=='undefined'){window.addEventListener('resize',()=>{if($('topology').classList.contains('active'))renderTopology()});window.addEventListener('pagehide',()=>{void disconnectTransport(false)});if(navigator.serial?.addEventListener)navigator.serial.addEventListener('disconnect',e=>{if(e.target===state.serialPort)void disconnectTransport()})}
  $('topology-reset').onclick=()=>{if(window.WireCheck3D)window.WireCheck3D.reset();renderTopology()};$('topology-zoom-in').onclick=()=>window.WireCheck3D?.zoom(1);$('topology-zoom-out').onclick=()=>window.WireCheck3D?.zoom(-1);
  $('board-profile').onchange=e=>{try{selectBoard(e.target.value)}catch(err){e.target.value=state.board;setTransportNote(err.message)}};
  const pinChange=(key,e)=>{const old=state[key],value=key==='vcc_sense'||key==='gnd_sense'?(e.target.value===''?null:Number(e.target.value)):Number(e.target.value);state[key]=value;try{validateProject(boardConfig(),state.parts);persistLocalState();render();syncHardware()}catch(err){state[key]=old;syncPinSelectors();setTransportNote(`Change rejected: ${err.message}`)}};
  $('sda').onchange=e=>pinChange('sda',e);$('scl').onchange=e=>pinChange('scl',e);$('vcc-sense').onchange=e=>pinChange('vcc_sense',e);$('gnd-sense').onchange=e=>pinChange('gnd_sense',e);
  $('component-type').onchange=()=>{$('component-arg-label').firstChild.textContent=$('component-type').value==='I'?'Address (hex)':'Signal GPIO';$('component-arg').value=$('component-type').value==='I'?'0x76':'27'};$('component-search')?.addEventListener('input',e=>renderCatalog(e.target.value));renderCatalog();
  $('add-component').onclick=()=>{if(state.parts.length>=8)return alert('At most 8 components are supported.');const type=$('component-type').value,name=$('component-name').value.trim()||'New component',raw=$('component-arg').value.trim(),arg=type==='I'?parseAddress(raw):/^\d+$/.test(raw)?Number(raw):NaN;try{const next=[...state.parts,{name,type,arg,state:type==='Z'?'check':'unknown'}];validateProject(boardConfig(),next);state.parts=next;logEvent('Added',state.parts.at(-1));$('add-details').open=false;render();syncHardware()}catch(err){const e=$('form-error');e.hidden=false;e.textContent=err.message}};
  $('pair-a').onchange=()=>renderComponents();$('pair-test').onclick=()=>{const a=+$('pair-a').value,b=+$('pair-b').value;if(a===b||configuredPins().has(a)||configuredPins().has(b)){$('pair-result').className='result warning';$('pair-result').textContent='Choose two distinct unused GPIOs; configured bus, component, VCC, and ground pins are excluded.';return}logEvent('GPIO-pair weak-pull screening',null);if(state.transport!=='sim'&&state.connected){state.pairPending=true;state.pair={a,b};sendHardware(`P ${a} ${b}\n`);$('pair-result').className='result warning';$('pair-result').textContent=`Waiting for GPIO${a}/GPIO${b} weak-pull evidence…`;return}state.pair={a,b,short:false,agreement:100};$('pair-result').className='result success';$('pair-result').textContent=`SIMULATION ONLY: GPIO-pair screening result is simulated; no physical continuity was measured.`};
  $('endurance-test').onclick=()=>{const btn=$('endurance-test');btn.disabled=true;let left=10;btn.textContent='Testing… 10s';const timer=setInterval(()=>{left--;btn.textContent=`Testing… ${left}s`;if(left<=0){clearInterval(timer);btn.disabled=false;btn.textContent='Run 10-second test';$('endurance-result').className='result success';$('endurance-result').textContent='Result: PASS (simulated). Real hardware confirmation is not performed by the public site.';logEvent('10-second endurance test complete',null);renderHistory()}},1000)};
  $('logic-capture-import').onclick=async()=>{const file=$('logic-capture-file').files[0];if(!file){$('logic-capture-result').textContent='Choose a CSV or JSON capture first.';return}try{if(file.size>MAX_CAPTURE_BYTES)throw Error('Capture exceeds 2 MiB.');const result=analyzeLogicCapture(await file.text());$('logic-capture-result').className=`result ${result.state==='ok'?'success':result.state==='fault'?'warning':''}`;$('logic-capture-result').textContent=formatCaptureResult(result)}catch(e){$('logic-capture-result').className='result warning';$('logic-capture-result').textContent=`Capture rejected: ${e.message}`}};
  document.querySelectorAll('[data-download]').forEach(b=>b.onclick=()=>{const what=b.dataset.download;if(what==='artifact')download('wirecheck.project.json',JSON.stringify(artifact(),null,2),'application/json');if(what==='pinout-md')download('wirecheck_pinout.md',pinout('md'));if(what==='pinout-json')download('wirecheck_pinout.json',pinout('json'),'application/json');if(what==='pinout-csv')download('wirecheck_pinout.csv',pinout('csv'),'text/csv');if(what==='report')download('wirecheck_report.json',JSON.stringify({project:artifact(),events:state.events},null,2),'application/json');if(what==='events-csv')download('wirecheck_events.csv','time,component,event\n'+state.events.map(e=>[e.at,e.component,e.action].map(csvCell).join(',')).join('\n'),'text/csv');if(what==='capture-example')download('wirecheck_i2c_example.csv','timestamp,address,direction,ack,frequency_hz\n0.001,0x3c,write,ACK,100000\n0.002,0x3c,read,ACK,100000\n','text/csv')});
  $('clear-history').onclick=()=>{state.events=[];persistLocalState();renderHistory()};$('clear-saved-data').onclick=()=>clearSavedData();
  $('import-button').onclick=async()=>{const file=$('import-file').files[0];if(!file)return alert('Choose a JSON or Markdown artifact first.');try{if(file.size>MAX_CAPTURE_BYTES)throw Error('Artifact exceeds 2 MiB.');const {board,parts}=parseProjectArtifact(await file.text());if(board.board)selectBoard(board.board);Object.assign(state,{board:board.board||state.board,sda:board.sda,scl:board.scl,vcc_sense:board.vcc_sense??null,gnd_sense:board.gnd_sense??null,parts});logEvent('Imported WireCheck project',null);render();syncHardware();setTransportNote('Project imported. In the public browser dashboard it runs in the local simulator unless hardware is connected.')}catch(e){alert(`Import rejected: ${e.message}`)}};
  $('download-firmware').onclick=()=>download(`wirecheck_${state.board}.ino`,$('firmware-code').textContent,'text/plain');$('copy-firmware').onclick=async()=>{const status=$('firmware-copy-status');try{await navigator.clipboard.writeText($('firmware-code').textContent);status.textContent='Firmware copied.'}catch{status.textContent='Clipboard access is unavailable. Use the download button instead.'}};loadFirmware();
}
readLocalState();bind();render();
if(typeof globalThis!=='undefined')globalThis.__wirecheck={state,BOARD_PROFILES,COMPONENT_CATALOG,CATALOG_CONNECTIONS,connectionText,gpioRequirement,gpioBudget,selectBoard,applyTelemetry,renderComponents,renderTopology,command,analyzeLogicCapture,parseLogicCapture,csvParse,validateProject,artifact,pinout,render,disconnectTransport,syncPinSelectors,formatCaptureResult,readLocalState,persistLocalState,clearSavedData,sendHardware,parseProjectArtifact};
