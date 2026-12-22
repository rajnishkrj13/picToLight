#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <PubSubClient.h>
#include <ArduinoJson.h>
#include <TM1637Display.h>
#include <time.h>
#include "config.h"

constexpr int led = 25;
constexpr int button = 27;
TM1637Display display(18, 19);
WiFiClientSecure network;
PubSubClient mqtt(network);
String commandTopic, eventTopic, clearTopic;
String commandId, productId, binId, lastClosed;
uint32_t expiresAt = 0;
uint32_t heartbeatAt = 0;
uint32_t reportAt = 0;
uint32_t reconnectAt = 0;
uint32_t changedAt = 0;
int quantity = 0;
bool previousButton = HIGH;
bool stableButton = HIGH;
bool awaitingReceipt = false;
bool armed = false;

enum class Event { Heartbeat, Lit, Confirmed };

void publishEvent(Event event) {
  JsonDocument payload;
  payload["secret"] = EVENT_SECRET;
  if (event == Event::Heartbeat) {
    payload["kind"] = "heartbeat";
    payload["firmware"] = "0.2.0";
  } else {
    payload["commandId"] = commandId;
    if (event == Event::Lit) {
      payload["kind"] = "lit";
    } else {
      payload["kind"] = "ack";
      payload["binId"] = binId;
      payload["productId"] = productId;
      payload["quantity"] = quantity;
      payload["ok"] = true;
    }
  }
  char output[600];
  serializeJson(payload, output);
  mqtt.publish(eventTopic.c_str(), output, false);
}

void clearTray() {
  if (commandId.length()) lastClosed = commandId;
  commandId = "";
  awaitingReceipt = false;
  armed = false;
  digitalWrite(led, LOW);
  display.clear();
}

void onMessage(char* topic, byte* data, unsigned int length) {
  if (clearTopic == topic) {
    String cleared;
    for (unsigned int i = 0; i < length; ++i) cleared += (char)data[i];
    if (cleared == commandId) clearTray();
    return;
  }
  JsonDocument packet;
  if (deserializeJson(packet, data, length)) return;
  const String id = packet["commandId"] | "";
  const int ttl = packet["ttl"] | 0;
  const int requested = packet["quantity"] | 0;
  const String bin = packet["binId"] | "";
  const String product = packet["productId"] | "";
  if (id.length() != 36 || id == lastClosed || commandId.length() ||
      ttl <= 0 || ttl > 60000 || requested < 1 || requested > 9999 ||
      bin.length() != 36 || product.length() != 36) return;
  commandId = id;
  binId = bin;
  productId = product;
  quantity = requested;
  expiresAt = millis() + ttl;
  armed = digitalRead(button) == HIGH;
  digitalWrite(led, HIGH);
  display.showNumberDec(quantity);
  publishEvent(Event::Lit);
  reportAt = millis() + 5000;
}

void setup() {
  pinMode(led, OUTPUT);
  pinMode(button, INPUT_PULLUP);
  display.setBrightness(5);
  clearTray();
  WiFi.mode(WIFI_STA);
  WiFi.begin(WIFI_NAME, WIFI_PASSWORD);
  configTime(0, 0, NTP_SERVER);
  network.setCACert(BROKER_CA);
  mqtt.setServer(BROKER_HOST, 8883);
  mqtt.setBufferSize(1024);
  mqtt.setSocketTimeout(3);
  mqtt.setCallback(onMessage);
  const String prefix = String("swos/") + DEVICE_ID;
  commandTopic = prefix + "/command";
  eventTopic = prefix + "/event";
  clearTopic = prefix + "/clear";
}

void loop() {
  const uint32_t now = millis();
  if (commandId.length() && int32_t(now - expiresAt) >= 0) clearTray();
  if (!mqtt.connected()) {
    clearTray();
    if (WiFi.status() == WL_CONNECTED && time(nullptr) > 1700000000 &&
        int32_t(now - reconnectAt) >= 0) {
      reconnectAt = now + 5000;
      if (mqtt.connect(DEVICE_ID, DEVICE_ID, BROKER_PASSWORD)) {
        mqtt.subscribe(commandTopic.c_str(), 1);
        mqtt.subscribe(clearTopic.c_str(), 1);
        publishEvent(Event::Heartbeat);
        heartbeatAt = now + 10000;
      }
    }
    delay(10);
    return;
  }
  mqtt.loop();
  const bool reading = digitalRead(button);
  if (reading != previousButton) { previousButton = reading; changedAt = now; }
  if (reading != stableButton && now - changedAt > 40) {
    stableButton = reading;
    if (stableButton == HIGH) armed = true;
    if (stableButton == LOW && armed && commandId.length() && !awaitingReceipt) {
      awaitingReceipt = true;
      publishEvent(Event::Confirmed);
      reportAt = now + 1000;
    }
  }
  if (int32_t(now - heartbeatAt) >= 0) {
    heartbeatAt = now + 10000;
    publishEvent(Event::Heartbeat);
  }
  if (commandId.length() && int32_t(now - reportAt) >= 0) {
    reportAt = now + (awaitingReceipt ? 1000 : 5000);
    publishEvent(awaitingReceipt ? Event::Confirmed : Event::Lit);
  }
  delay(10);
}
