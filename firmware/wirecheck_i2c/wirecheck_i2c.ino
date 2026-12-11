// WireCheck probe for the classic ESP32 DevKit. Reports over USB (115200) and Wi-Fi (UDP).
// No need to edit this per project: the dashboard sends the list of components.
//   "C <id> <sda> <scl> I:60;D:4;S:32;B:13;Z:25;O:26"  set the components
//   "T <index>"                                        switch on one output so you can check it
#include <WiFi.h>
#include <WiFiUdp.h>
#include <Wire.h>

// Your 2.4 GHz hotspot (the ESP32 cannot join 5 GHz). Leave the name empty for USB only.
const char *WIFI_NAME = "";
const char *WIFI_PASSWORD = "";
const int UDP_PORT = 4210;
WiFiUDP udp;

const int MAX_PARTS = 8;
struct Part { char type; int arg; };  // arg: I2C address for 'I', otherwise the pin
Part parts[MAX_PARTS];
int partCount = 0, sdaPin = 21, sclPin = 22;
long configId = 0;
int dhtEdges[MAX_PARTS];
unsigned long dhtRead[MAX_PARTS];

bool usable(int p) {
  const int ok[] = {4, 5, 13, 14, 15, 16, 17, 18, 19, 21, 22, 23, 25, 26, 27, 32, 33};
  for (int x : ok) if (x == p) return true;
  return false;
}

bool wifiUp() {
  return WiFi.status() == WL_CONNECTED;
}

// A connected, powered line beats the ESP32's weak pull-down, so it reads HIGH.
bool pulledUp(int pin) {
  pinMode(pin, INPUT_PULLDOWN);
  delay(5);
  return digitalRead(pin) == HIGH;
}

// Nothing connected: the pin simply follows whichever internal resistor is on.
bool floating(int pin) {
  bool low = !pulledUp(pin);
  pinMode(pin, INPUT_PULLUP);
  delay(5);
  bool high = digitalRead(pin) == HIGH;
  pinMode(pin, INPUT);
  return low && high;
}

// A DHT11/22 answers a start pulse with a burst of about 80 level changes.
int dhtPulse(int pin) {
  pinMode(pin, OUTPUT);
  digitalWrite(pin, LOW);
  delay(20);
  pinMode(pin, INPUT_PULLUP);
  int edges = 0, last = digitalRead(pin);
  unsigned long start = micros();
  while (micros() - start < 8000) {
    int now = digitalRead(pin);
    if (now != last) { edges++; last = now; }
  }
  return edges;
}

void drive(int index) {
  if (index < 0 || index >= partCount) return;
  int pin = parts[index].arg;
  if (parts[index].type == 'Z') {         // buzzer: 2 kHz tone for 1 s (passive or active)
    pinMode(pin, OUTPUT);
    for (int i = 0; i < 2000; i++) {
      digitalWrite(pin, HIGH); delayMicroseconds(250);
      digitalWrite(pin, LOW);  delayMicroseconds(250);
    }
  } else if (parts[index].type == 'O') {  // LED or relay module: three slow blinks
    pinMode(pin, OUTPUT);
    for (int i = 0; i < 3; i++) {
      digitalWrite(pin, HIGH); delay(400);
      digitalWrite(pin, LOW);  delay(400);
    }
  } else {
    return;
  }
  pinMode(pin, INPUT);
}

void apply(char *line) {
  int index, sda, scl, used = 0;
  long id;
  if (sscanf(line, "T %d", &index) == 1) { drive(index); return; }
  if (sscanf(line, "C %ld %d %d %n", &id, &sda, &scl, &used) < 3) return;
  if (!usable(sda) || !usable(scl) || sda == scl) return;
  sdaPin = sda;
  sclPin = scl;
  configId = id;
  partCount = 0;
  for (char *item = strtok(line + used, ";\r\n"); item && partCount < MAX_PARTS;
       item = strtok(NULL, ";\r\n")) {
    char type;
    int arg;
    if (sscanf(item, "%c:%d", &type, &arg) != 2) continue;
    if (type == 'I' ? (arg < 1 || arg > 126) : !usable(arg)) continue;
    parts[partCount] = {type, arg};
    dhtRead[partCount] = 0;
    dhtEdges[partCount] = -1;
    partCount++;
  }
}

void readCommands() {
  static char buffer[200];
  if (Serial.available()) {
    int n = Serial.readBytesUntil('\n', buffer, sizeof(buffer) - 1);
    buffer[n] = 0;
    apply(buffer);
  }
  if (wifiUp() && udp.parsePacket()) {
    int n = udp.read(buffer, sizeof(buffer) - 1);
    if (n > 0) {
      buffer[n] = 0;
      apply(buffer);
    }
  }
}

String scan(int sda, int scl) {
  String found = "";
  Wire.begin(sda, scl);
  Wire.setTimeOut(20);
  for (int a = 1; a < 127; a++) {
    Wire.beginTransmission(a);
    if (Wire.endTransmission() == 0) {
      if (found.length()) found += ",";
      found += a;
    }
  }
  Wire.end();
  return found;
}

void setup() {
  Serial.begin(115200);
  Serial.setTimeout(50);
  if (strlen(WIFI_NAME)) {
    WiFi.mode(WIFI_STA);
    WiFi.begin(WIFI_NAME, WIFI_PASSWORD);  // connects in the background; USB works meanwhile
    udp.begin(UDP_PORT);
  }
}

void loop() {
  readCommands();

  bool i2c = false;
  for (int i = 0; i < partCount; i++) if (parts[i].type == 'I') i2c = true;
  bool sda = false, scl = false;
  String found = "", reversed = "";
  if (i2c) {
    sda = pulledUp(sdaPin);
    scl = pulledUp(sclPin);
    if (sda && scl) {
      found = scan(sdaPin, sclPin);
      reversed = scan(sclPin, sdaPin);  // devices that only answer here have swapped wires
    }
  }

  String results = "";
  for (int i = 0; i < partCount; i++) {
    int pin = parts[i].arg, value = 0;
    if (parts[i].type == 'D') {
      if (!dhtRead[i] || millis() - dhtRead[i] > 2500) {  // DHT sensors need a rest
        dhtEdges[i] = dhtPulse(pin);
        dhtRead[i] = millis();
      }
      value = dhtEdges[i];
    } else if (parts[i].type == 'S') {
      if (floating(pin)) value = -1;
      else value = (pin == 32 || pin == 33) ? analogRead(pin) : digitalRead(pin);
    } else if (parts[i].type == 'B') {
      pinMode(pin, INPUT_PULLUP);
      delay(2);
      value = digitalRead(pin) == LOW;
    }
    if (i) results += ",";
    results += value;
  }

  char out[1200];
  snprintf(out, sizeof(out),
           "{\"cfg\":%ld,\"sda\":%d,\"scl\":%d,\"found\":[%s],\"reversed\":[%s],\"r\":[%s]}",
           configId, sda, scl, found.c_str(), reversed.c_str(), results.c_str());
  Serial.println(out);
  if (wifiUp()) {
    udp.beginPacket(WiFi.broadcastIP(), UDP_PORT);  // no need to know the laptop's address
    udp.print(out);
    udp.endPacket();
  }
  delay(700);
}
