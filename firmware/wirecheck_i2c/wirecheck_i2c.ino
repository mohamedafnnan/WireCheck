// WireCheck probe for a classic ESP32 DevKit.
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
int sdaPin = 21, sclPin = 22;
int vccSensePin = -1, gndSensePin = -1;
long configId = 0;
unsigned long lastReport = 0;
unsigned long dhtRead[MAX_PARTS];
int dhtResult[MAX_PARTS];
int pairA = -1, pairB = -1;
bool pairRequested = false;
int buzzerProbeIndex = -1;

bool usablePin(int pin) {
  const int supported[] = {4, 5, 13, 14, 15, 16, 17, 18, 19, 21, 22, 23, 25, 26, 27, 32, 33};
  for (int candidate : supported) if (candidate == pin) return true;
  return false;
}

bool usableSensePin(int pin) {
  return pin == 32 || pin == 33;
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
  unsigned long long nonce = strtoull(nonceText, nullptr, 10);
  if (!nonce || nonce <= lastNonce || strlen(signature) != 64) return false;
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

const char *vccState(int mv) {
  if (mv < 0) return "unknown";
  if (mv < 2800) return "low";
  if (mv <= 3600) return "ok";
  return "high";
}

const char *gndState(int mv) {
  if (mv < 0) return "unknown";
  if (mv <= 300) return "ok";
  if (mv >= 1200) return "open";
  return "check";
}

void drive(int index) {
  if (index < 0 || index >= partCount) return;
  if (parts[index].type != 'Z' && parts[index].type != 'O') return;
  int pin = parts[index].arg;
  pinMode(pin, OUTPUT);
  if (parts[index].type == 'Z') {
    for (int i = 0; i < 1000; ++i) {
      digitalWrite(pin, HIGH); delayMicroseconds(250);
      digitalWrite(pin, LOW); delayMicroseconds(250);
    }
  } else {
    for (int i = 0; i < 3; ++i) {
      digitalWrite(pin, HIGH); delay(250);
      digitalWrite(pin, LOW); delay(250);
    }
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
    ledcSetup(0, frequency, 8);
    ledcAttachPin(pin, 0);
    ledcWriteTone(0, frequency);
    delay(450);
    ledcWriteTone(0, 0);
    ledcDetachPin(pin);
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

void apply(char *line) {
  int index, sda, scl, used = 0;
  long id;
  if (sscanf(line, "T %d", &index) == 1) { drive(index); return; }
  if (sscanf(line, "M %d", &index) == 1) { buzzerProbeIndex = index; return; }
  if (sscanf(line, "P %d %d", &index, &sda) == 2) {
    if (usablePin(index) && usablePin(sda) && index != sda && index != sdaPin && index != sclPin && sda != sdaPin && sda != sclPin) {
      pairA = index; pairB = sda; pairRequested = true;
    }
    return;
  }
  if (sscanf(line, "C %ld %d %d %n", &id, &sda, &scl, &used) < 3) return;
  Part candidate[MAX_PARTS];
  int count = 0;
  int nextVccSense = -1, nextGndSense = -1;
  for (char *item = strtok(line + used, ";\r\n"); item && count < MAX_PARTS;
       item = strtok(nullptr, ";\r\n")) {
    char type;
    int arg;
    if (sscanf(item, "%c:%d", &type, &arg) != 2) return;
    if (type == 'V') { nextVccSense = arg; continue; }
    if (type == 'G') { nextGndSense = arg; continue; }
    candidate[count++] = {type, arg};
  }
  if (!validConfiguration(candidate, count, sda, scl, nextVccSense, nextGndSense)) return;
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
  if (Serial.available()) {
    int n = Serial.readBytesUntil('\n', buffer, sizeof(buffer) - 1);
    buffer[n] = 0;
    apply(buffer);
  }
  if (wifiConfigured) {
    int packetSize = udp.parsePacket();
    if (packetSize) {
      IPAddress sender = udp.remoteIP();
      int n = udp.read(buffer, sizeof(buffer) - 1);
      if (n > 0) {
        buffer[n] = 0;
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
  int vccMv = vccSensePin >= 0 ? (readSenseMillivolts(vccSensePin) * 403 / 100) : -1;
  int gndMv = -1;
  if (gndSensePin >= 0) {
    pinMode(gndSensePin, INPUT_PULLUP);
    gndMv = readSenseMillivolts(gndSensePin);
    pinMode(gndSensePin, INPUT);
  }
  char out[1500];
  snprintf(out, sizeof(out),
           "{\"cfg\":%ld,\"sda\":%d,\"scl\":%d,\"found\":[%s],\"reversed\":[%s],\"r\":[%s],\"line\":{\"sda_drive_low\":%d,\"scl_drive_low\":%d,\"sda_released_high\":%d,\"scl_released_high\":%d,\"sda_external_high\":%d,\"scl_external_high\":%d},\"rail\":{\"vcc_mv\":%d,\"vcc_state\":\"%s\",\"gnd_mv\":%d,\"gnd_state\":\"%s\"},\"gpio_pair\":%s}",
           configId,
           sdaProbe.releasedHigh, sclProbe.releasedHigh,
           found.c_str(), reversed.c_str(), results.c_str(),
           sdaProbe.driveLow, sclProbe.driveLow,
           sdaProbe.releasedHigh, sclProbe.releasedHigh,
           sdaProbe.externalHigh, sclProbe.externalHigh,
           vccMv, vccState(vccMv), gndMv, gndState(gndMv), pairTelemetry.c_str());
  Serial.println(out);
  if (wifiConfigured) {
    if (dashboardIp == IPAddress(0, 0, 0, 0)) udp.beginPacket(WiFi.broadcastIP(), UDP_PORT);
    else udp.beginPacket(dashboardIp, UDP_PORT);
    udp.print(out);
    udp.endPacket();
  }
  delay(700);
}
