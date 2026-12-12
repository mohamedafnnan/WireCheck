// WireCheck board profile: ESP32-S3-DevKitC-1; avoid GPIO35-37 on Octal flash/PSRAM variants.
// The protocol is shared; GPIO validation is intentionally board-specific.
// USB commands are local. Wi-Fi commands must be HMAC-SHA256 authenticated.
// Create wirecheck_secrets.h beside this file with:
//   #define WIRECHECK_AUTH_TOKEN "a-long-random-secret"
#include <Arduino.h>
#include <WiFi.h>
#include <WiFiUdp.h>
#include <Wire.h>
#include "mbedtls/md.h"

#if __has_include("wirecheck_secrets.h")
#include "wirecheck_secrets.h"
#else
#define WIRECHECK_AUTH_TOKEN "CHANGE_ME"
#define WIRECHECK_WIFI_NAME ""
#define WIRECHECK_WIFI_PASSWORD ""
#endif

const uint16_t UDP_PORT = 4210;
const int MAX_PARTS = 8;
const int DHT_OK = 1;
const int DHT_TIMEOUT = -1;
const int DHT_BAD_CHECKSUM = -2;

WiFiUDP udp;
IPAddress dashboardIp;
bool wifiConfigured = false;
unsigned long long lastNonce = 0;

struct Part { char type; int arg; };
struct LineProbe {
  bool driveLow;
  bool releasedHigh;
  bool externalHigh;
};
Part parts[MAX_PARTS];
int partCount = 0;
int sdaPin = 8, sclPin = 9;
int vccSensePin = -1, gndSensePin = -1;
long configId = 0;
unsigned long lastReport = 0;
unsigned long dhtRead[MAX_PARTS];
int dhtResult[MAX_PARTS];
int pairA = -1, pairB = -1;
bool pairRequested = false;
int buzzerProbeIndex = -1;

bool usablePin(int pin) {
  const int supported[] = {0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 21, 26, 27, 28, 29, 30, 31, 32, 33, 34, 38, 39, 40, 41, 42, 43, 44, 45, 46, 47, 48};
  for (int candidate : supported) if (candidate == pin) return true;
  return false;
}

bool usableSensePin(int pin) {
  return pin >= 1 && pin <= 14;
}

bool knownType(char type) {
  return type == 'I' || type == 'D' || type == 'S' || type == 'B' || type == 'Z' || type == 'O';
}

bool constantTimeEqual(const String &a, const String &b) {
  if (a.length() != b.length()) return false;
  uint8_t different = 0;
  for (size_t i = 0; i < a.length(); ++i) different |= (uint8_t)(a[i] ^ b[i]);
  return different == 0;
}

String hmacHex(const String &message) {
  const mbedtls_md_info_t *info = mbedtls_md_info_from_type(MBEDTLS_MD_SHA256);
  unsigned char digest[32];
  mbedtls_md_hmac(info,
                  (const unsigned char *)WIRECHECK_AUTH_TOKEN,
                  strlen(WIRECHECK_AUTH_TOKEN),
                  (const unsigned char *)message.c_str(), message.length(), digest);
  const char hex[] = "0123456789abcdef";
  String result;
  result.reserve(64);
  for (unsigned char byte : digest) {
    result += hex[byte >> 4];
    result += hex[byte & 15];
  }
  return result;
}

bool verifyAuthenticated(char *line, char **payloadOut) {
  if (strncmp(line, "A ", 2) != 0 || !strcmp(WIRECHECK_AUTH_TOKEN, "CHANGE_ME")) return false;
  char *nonceText = line + 2;
  char *separator = strchr(nonceText, ' ');
  if (!separator) return false;
  *separator = 0;
  char *signature = separator + 1;
  separator = strchr(signature, ' ');
  if (!separator) return false;
  *separator = 0;
  char *payload = separator + 1;
  if (!*nonceText || strlen(signature) != 64) return false;
  unsigned long long nonce = 0;
  for (char *digit = nonceText; *digit; ++digit) {
    if (!isdigit((unsigned char)*digit)) return false;
    unsigned int value = (unsigned int)(*digit - '0');
    if (nonce > (~0ULL - value) / 10ULL) return false;
    nonce = nonce * 10ULL + value;
  }
  if (!nonce || nonce <= lastNonce) return false;
  String signedMessage = String(nonceText) + "\n" + String(payload);
  if (!constantTimeEqual(String(signature), hmacHex(signedMessage))) return false;
  lastNonce = nonce;
  *payloadOut = payload;
  return true;
}

LineProbe probeLine(int pin) {
  LineProbe result;
  pinMode(pin, INPUT);
  delayMicroseconds(20);
  result.externalHigh = digitalRead(pin) == HIGH;
  pinMode(pin, INPUT_PULLUP);
  delayMicroseconds(20);
  result.releasedHigh = digitalRead(pin) == HIGH;
  pinMode(pin, OUTPUT_OPEN_DRAIN);
  digitalWrite(pin, LOW);
  delayMicroseconds(20);
  result.driveLow = digitalRead(pin) == LOW;
  digitalWrite(pin, HIGH);  // release the open-drain output
  pinMode(pin, INPUT);
  return result;
}

String scan(int sda, int scl) {
  String found;
  Wire.begin(sda, scl);
  Wire.setClock(100000);
  Wire.setTimeOut(8);
  for (int address = 1; address < 127; ++address) {
    Wire.beginTransmission(address);
    if (Wire.endTransmission() == 0) {
      if (found.length()) found += ",";
      found += address;
    }
  }
  Wire.end();
  return found;
}

int readDhtFrame(int pin) {
  uint8_t data[5] = {0, 0, 0, 0, 0};
  pinMode(pin, OUTPUT);
  digitalWrite(pin, LOW);
  delay(20);  // valid for DHT11 and DHT22 start signals
  pinMode(pin, INPUT_PULLUP);
  delayMicroseconds(30);
  if (!pulseIn(pin, LOW, 120) || !pulseIn(pin, HIGH, 120)) return DHT_TIMEOUT;
  for (int bit = 0; bit < 40; ++bit) {
    if (!pulseIn(pin, LOW, 120)) return DHT_TIMEOUT;
    unsigned long highWidth = pulseIn(pin, HIGH, 150);
    if (!highWidth) return DHT_TIMEOUT;
    data[bit / 8] <<= 1;
    if (highWidth > 40) data[bit / 8] |= 1;
  }
  uint8_t checksum = (uint8_t)(data[0] + data[1] + data[2] + data[3]);
  return checksum == data[4] ? DHT_OK : DHT_BAD_CHECKSUM;
}

int readSenseMillivolts(int pin) {
  if (!usableSensePin(pin)) return -1;
  analogSetPinAttenuation(pin, ADC_11db);
  return analogReadMilliVolts(pin);
}

int medianSenseMillivolts(int pin, int &spanMv) {
  int readings[9];
  for (int i = 0; i < 9; ++i) {
    readings[i] = readSenseMillivolts(pin);
    if (i < 8) delayMicroseconds(500);
  }
  for (int i = 1; i < 9; ++i) {
    int value = readings[i], j = i - 1;
    while (j >= 0 && readings[j] > value) { readings[j + 1] = readings[j]; --j; }
    readings[j + 1] = value;
  }
  spanMv = readings[8] - readings[0];
  return readings[4];
}

const char *vccState(int mv, int spanMv) {
  if (mv < 0) return "unknown";
  if (mv < 2800) return "low";
  if (mv <= 3600) return spanMv > 100 ? "unstable" : "ok";
  return "high";
}

const char *gndState(int mv) {
  if (mv < 0) return "unknown";
  if (mv <= 300) return "ok";
  if (mv >= 1200) return "open";
  return "check";
}

void oledCommand(int address, uint8_t command) {
  Wire.beginTransmission(address);
  Wire.write(0x00);  // command stream
  Wire.write(command);
  Wire.endTransmission();
}

void oledInit(int address) {
  const uint8_t init[] = {
    0xAE, 0xD5, 0x80, 0xA8, 0x3F, 0xD3, 0x00, 0x40,
    0x8D, 0x14, 0x20, 0x00, 0xA1, 0xC8, 0xDA, 0x12,
    0x81, 0xCF, 0xD9, 0xF1, 0xDB, 0x40, 0xA4, 0xA6, 0xAF
  };
  for (uint8_t command : init) oledCommand(address, command);
}

void oledTestPattern(int address) {
  oledInit(address);
  // SSD1306 128x64 checkerboard: a visible test pattern proves the I²C
  // bus, controller address, display power, and panel data path together.
  for (uint8_t page = 0; page < 8; ++page) {
    oledCommand(address, 0xB0 | page);
    oledCommand(address, 0x00);
    oledCommand(address, 0x10);
    for (uint8_t block = 0; block < 8; ++block) {
      Wire.beginTransmission(address);
      Wire.write(0x40);  // display data stream
      uint8_t pattern = ((block + page) & 1) ? 0xAA : 0x55;
      for (uint8_t i = 0; i < 16; ++i) Wire.write(pattern);
      Wire.endTransmission();
    }
  }
}

void probeOled(int index) {
  if (index < 0 || index >= partCount || parts[index].type != 'I') return;
  int address = parts[index].arg;
  if (address != 0x3C && address != 0x3D) return;  // common SSD1306 addresses
  Wire.begin(sdaPin, sclPin);
  Wire.setClock(100000);
  Wire.setTimeOut(8);
  oledTestPattern(address);
  Wire.end();
}

void drive(int index) {
  if (index < 0 || index >= partCount) return;
  if (parts[index].type == 'I') {
    probeOled(index);
    return;
  }
  // Only the explicitly selected buzzer probe is actuated. LED/relay outputs
  // may control arbitrary loads and are always left for manual confirmation.
  if (parts[index].type != 'Z') return;
  int pin = parts[index].arg;
  pinMode(pin, OUTPUT);
  for (int i = 0; i < 1000; ++i) {
    digitalWrite(pin, HIGH); delayMicroseconds(250);
    digitalWrite(pin, LOW); delayMicroseconds(250);
  }
  digitalWrite(pin, LOW);
  pinMode(pin, INPUT);
}

String probePair(int a, int b) {
  if (!usablePin(a) || !usablePin(b) || a == b || a == sdaPin || a == sclPin || b == sdaPin || b == sclPin)
    return "{\"result\":\"inconclusive\",\"a\":-1,\"b\":-1,\"agreement\":0}";
  int same = 0, opposing = 0, total = 0;
  for (int direction = 0; direction < 2; ++direction) {
    pinMode(a, direction ? INPUT_PULLDOWN : INPUT_PULLUP);
    pinMode(b, direction ? INPUT_PULLUP : INPUT_PULLDOWN);
    for (int i = 0; i < 32; ++i) {
      delayMicroseconds(250);
      bool av = digitalRead(a) == HIGH, bv = digitalRead(b) == HIGH;
      same += av == bv;
      opposing += av != bv;
      ++total;
    }
  }
  pinMode(a, INPUT);
  pinMode(b, INPUT);
  int agreement = (same >= opposing ? same : opposing) * 100 / total;
  const char *result = same * 100 / total >= 90 ? "short" :
                       opposing * 100 / total >= 90 ? "separate" : "inconclusive";
  return String("{\"result\":\"") + result + "\",\"a\":" + a + ",\"b\":" + b +
         ",\"agreement\":" + agreement + "}";
}

void probeBuzzer(int index) {
  if (index < 0 || index >= partCount || parts[index].type != 'Z') return;
  int pin = parts[index].arg;
  pinMode(pin, INPUT);
  delay(350);  // room-noise baseline
  pinMode(pin, OUTPUT);
  digitalWrite(pin, HIGH);  // active-buzzer stimulus
  delay(650);
  const int tones[] = {660, 1250, 2400};
  for (int frequency : tones) {
    if (!ledcAttach(pin, frequency, 8)) continue;
    ledcWriteTone(pin, frequency);
    delay(450);
    ledcWriteTone(pin, 0);
    ledcDetach(pin);
  }
  digitalWrite(pin, LOW);
  pinMode(pin, INPUT);
}

bool validConfiguration(Part *candidate, int count, int sda, int scl, int vccSense, int gndSense) {
  if (count < 0 || count > MAX_PARTS || !usablePin(sda) || !usablePin(scl) || sda == scl) return false;
  if ((vccSense != -1 && !usableSensePin(vccSense)) || (gndSense != -1 && !usableSensePin(gndSense))) return false;
  if (vccSense != -1 && gndSense != -1 && vccSense == gndSense) return false;
  if (vccSense == sda || vccSense == scl || gndSense == sda || gndSense == scl) return false;
  for (int i = 0; i < count; ++i) {
    if (!knownType(candidate[i].type)) return false;
    if (candidate[i].type == 'I') {
      if (candidate[i].arg < 1 || candidate[i].arg > 126) return false;
      for (int j = 0; j < i; ++j)
        if (candidate[j].type == 'I' && candidate[j].arg == candidate[i].arg) return false;
    } else {
      if (!usablePin(candidate[i].arg) || candidate[i].arg == sda || candidate[i].arg == scl ||
          candidate[i].arg == vccSense || candidate[i].arg == gndSense) return false;
      for (int j = 0; j < i; ++j)
        if (candidate[j].type != 'I' && candidate[j].arg == candidate[i].arg) return false;
    }
  }
  return true;
}

bool parseUnsigned(char *&cursor, int maximum, int &value) {
  if (!cursor || !isdigit((unsigned char)*cursor)) return false;
  unsigned long parsed = 0;
  while (isdigit((unsigned char)*cursor)) {
    unsigned long digit = (unsigned long)(*cursor - '0');
    if (parsed > ((unsigned long)maximum - digit) / 10UL) return false;
    parsed = parsed * 10UL + digit;
    ++cursor;
  }
  value = (int)parsed;
  return true;
}

void skipSpaces(char *&cursor) {
  while (*cursor == ' ') ++cursor;
}

bool parseConfigurationHeader(char *line, int &id, int &sda, int &scl, char *&body) {
  if (line[0] != 'C' || line[1] != ' ') return false;
  char *cursor = line + 2;
  if (!parseUnsigned(cursor, 0x7fffffff, id) || *cursor != ' ') return false;
  skipSpaces(cursor);
  if (!parseUnsigned(cursor, 255, sda) || *cursor != ' ') return false;
  skipSpaces(cursor);
  if (!parseUnsigned(cursor, 255, scl)) return false;
  if (*cursor == '\0') { body = cursor; return true; }
  if (*cursor != ' ') return false;
  skipSpaces(cursor);
  body = cursor;
  return true;
}

bool parseSimpleCommand(char *line, char commandType, int &first, int *second) {
  if (line[0] != commandType || line[1] != ' ') return false;
  char *cursor = line + 2;
  if (!parseUnsigned(cursor, 255, first)) return false;
  if (!second) return *cursor == '\0';
  if (*cursor != ' ') return false;
  skipSpaces(cursor);
  if (!parseUnsigned(cursor, 255, *second)) return false;
  return *cursor == '\0';
}

uint32_t wirecheckCrc32(const char *text) {
  uint32_t crc = 0xFFFFFFFFUL;
  while (*text) {
    crc ^= (uint8_t)*text++;
    for (int bit = 0; bit < 8; ++bit)
      crc = (crc >> 1) ^ ((crc & 1) ? 0xEDB88320UL : 0);
  }
  return (~crc) & 0x7FFFFFFFUL;
}

int expectedConfigId(int sda, int scl, const char *body) {
  char canonical[300];
  int length = snprintf(canonical, sizeof(canonical), "%d %d %s", sda, scl, body);
  if (length < 0 || length >= (int)sizeof(canonical)) return -1;
  return (int)wirecheckCrc32(canonical);
}

bool pinReserved(int pin) {
  if (pin == sdaPin || pin == sclPin || pin == vccSensePin || pin == gndSensePin) return true;
  for (int i = 0; i < partCount; ++i)
    if (parts[i].type != 'I' && parts[i].arg == pin) return true;
  return false;
}

void apply(char *line) {
  int index, second;
  if (parseSimpleCommand(line, 'T', index, nullptr)) { drive(index); return; }
  if (parseSimpleCommand(line, 'M', index, nullptr)) { buzzerProbeIndex = index; return; }
  if (parseSimpleCommand(line, 'P', index, &second)) {
    if (usablePin(index) && usablePin(second) && index != second &&
        !pinReserved(index) && !pinReserved(second)) {
      pairA = index; pairB = second; pairRequested = true;
    }
    return;
  }
  int id, sda, scl;
  char *body = nullptr;
  if (!parseConfigurationHeader(line, id, sda, scl, body)) return;
  String originalBody(body);
  Part candidate[MAX_PARTS];
  int count = 0;
  int nextVccSense = -1, nextGndSense = -1;
  char *item = body;
  while (*item) {
    char *separator = strchr(item, ';');
    if (separator) *separator = '\0';
    if (!item[0] || item[1] != ':' || !item[2]) return;
    char type = item[0];
    char *number = item + 2;
    int arg, maximum = (type == 'I') ? 126 : 255;
    if (!parseUnsigned(number, maximum, arg) || *number != '\0') return;
    if (type == 'V') {
      if (nextVccSense != -1) return;
      nextVccSense = arg;
    } else if (type == 'G') {
      if (nextGndSense != -1) return;
      nextGndSense = arg;
    } else {
      if (count >= MAX_PARTS) return;
      candidate[count++] = {type, arg};
    }
    if (!separator) break;
    item = separator + 1;
    if (!*item) return;
  }
  if (!validConfiguration(candidate, count, sda, scl, nextVccSense, nextGndSense)) return;
  if (expectedConfigId(sda, scl, originalBody.c_str()) != id) return;
  configId = id;
  sdaPin = sda;
  sclPin = scl;
  vccSensePin = nextVccSense;
  gndSensePin = nextGndSense;
  partCount = count;
  for (int i = 0; i < partCount; ++i) {
    parts[i] = candidate[i];
    dhtRead[i] = 0;
    dhtResult[i] = DHT_TIMEOUT;
    if (parts[i].type == 'B') pinMode(parts[i].arg, INPUT_PULLUP);
  }
}

void readCommands() {
  static char buffer[240];
  static size_t serialLength = 0;
  static bool serialOverflow = false;
  while (Serial.available()) {
    int value = Serial.read();
    if (value == '\n') {
      if (!serialOverflow && serialLength) {
        buffer[serialLength] = 0;
        apply(buffer);
      }
      serialLength = 0;
      serialOverflow = false;
    } else if (value == '\r') {
      continue;
    } else if (value == 0) {
      serialOverflow = true;
    } else if (serialLength < sizeof(buffer) - 1 && !serialOverflow) {
      buffer[serialLength++] = (char)value;
    } else {
      serialOverflow = true;
    }
  }
  if (wifiConfigured) {
    int packetSize = udp.parsePacket();
    if (packetSize) {
      IPAddress sender = udp.remoteIP();
      int n = udp.read(buffer, sizeof(buffer) - 1);
      while (udp.available()) udp.read();
      if (n > 0 && packetSize < (int)sizeof(buffer) && n == packetSize &&
          !memchr(buffer, 0, n)) {
        buffer[n] = 0;
        while (n > 0 && (buffer[n - 1] == '\r' || buffer[n - 1] == '\n')) buffer[--n] = 0;
        if (strchr(buffer, '\r') || strchr(buffer, '\n')) return;
        char *payload = nullptr;
        if (verifyAuthenticated(buffer, &payload)) {
          dashboardIp = sender;
          apply(payload);
        }
      }
    }
  }
}

void setup() {
  Serial.begin(115200);
  Serial.setTimeout(50);
  if (strlen(WIRECHECK_WIFI_NAME) && strcmp(WIRECHECK_AUTH_TOKEN, "CHANGE_ME")) {
    WiFi.mode(WIFI_STA);
    WiFi.begin(WIRECHECK_WIFI_NAME, WIRECHECK_WIFI_PASSWORD);
    udp.begin(UDP_PORT);
    wifiConfigured = true;
  }
}

void loop() {
  readCommands();
  if (buzzerProbeIndex >= 0) {
    int index = buzzerProbeIndex;
    buzzerProbeIndex = -1;
    probeBuzzer(index);
  }
  bool hasI2c = false;
  for (int i = 0; i < partCount; ++i) if (parts[i].type == 'I') hasI2c = true;
  LineProbe sdaProbe = {true, true, true};
  LineProbe sclProbe = {true, true, true};
  String found, reversed;
  if (hasI2c) {
    sdaProbe = probeLine(sdaPin);
    sclProbe = probeLine(sclPin);
    if (sdaProbe.driveLow && sclProbe.driveLow && sdaProbe.releasedHigh && sclProbe.releasedHigh) {
      found = scan(sdaPin, sclPin);
      reversed = scan(sclPin, sdaPin);
    }
  }
  String results;
  for (int i = 0; i < partCount; ++i) {
    int value = 0;
    if (parts[i].type == 'D') {
      if (!dhtRead[i] || millis() - dhtRead[i] > 2500) {
        dhtResult[i] = readDhtFrame(parts[i].arg);
        dhtRead[i] = millis();
      }
      value = dhtResult[i];
    } else if (parts[i].type == 'S') {
      pinMode(parts[i].arg, INPUT);
      value = (parts[i].arg == 32 || parts[i].arg == 33) ? analogRead(parts[i].arg) : digitalRead(parts[i].arg);
    } else if (parts[i].type == 'B') {
      pinMode(parts[i].arg, INPUT_PULLUP);
      value = digitalRead(parts[i].arg) == LOW;
    }
    if (i) results += ",";
    results += value;
  }
  String pairTelemetry = pairRequested ? probePair(pairA, pairB) :
                         "{\"result\":\"none\",\"a\":-1,\"b\":-1,\"agreement\":0}";
  pairRequested = false;
  int gndMv = -1;
  if (gndSensePin >= 0) {
    pinMode(gndSensePin, INPUT_PULLUP);  // internal weak pull-up; never push-pull drive an unknown circuit
    int senseSpan = 0;
    gndMv = medianSenseMillivolts(gndSensePin, senseSpan);
    pinMode(gndSensePin, INPUT);
  }
  int adcSpanMv = 0;
  int vccAdcMv = vccSensePin >= 0 ? medianSenseMillivolts(vccSensePin, adcSpanMv) : -1;
  int vccMv = vccAdcMv >= 0 ? (vccAdcMv * 133 + 16) / 33 : -1;
  int vccSpanMv = vccSensePin >= 0 ? (adcSpanMv * 133 + 16) / 33 : -1;
  char out[2048];
  int written = snprintf(out, sizeof(out),
           "{\"cfg\":%ld,\"sda\":%d,\"scl\":%d,\"found\":[%s],\"reversed\":[%s],\"r\":[%s],\"line\":{\"sda_drive_low\":%d,\"scl_drive_low\":%d,\"sda_released_high\":%d,\"scl_released_high\":%d,\"sda_external_high\":%d,\"scl_external_high\":%d},\"rail\":{\"vcc_mv\":%d,\"vcc_span_mv\":%d,\"vcc_state\":\"%s\",\"gnd_mv\":%d,\"gnd_state\":\"%s\"},\"gpio_pair\":%s}",
           configId,
           sdaPin, sclPin,
           found.c_str(), reversed.c_str(), results.c_str(),
           sdaProbe.driveLow, sclProbe.driveLow,
           sdaProbe.releasedHigh, sclProbe.releasedHigh,
           sdaProbe.externalHigh, sclProbe.externalHigh,
           vccMv, vccSpanMv, vccState(vccMv, vccSpanMv), gndMv, gndState(gndMv), pairTelemetry.c_str());
  if (written < 0 || written >= (int)sizeof(out)) {
    Serial.println("{\"error\":\"telemetry_truncated\"}");
    delay(700);
    return;
  }
  Serial.println(out);
  if (wifiConfigured) {
    if (dashboardIp == IPAddress(0, 0, 0, 0)) udp.beginPacket(WiFi.broadcastIP(), UDP_PORT);
    else udp.beginPacket(dashboardIp, UDP_PORT);
    udp.print(out);
    udp.endPacket();
  }
  delay(700);
}
