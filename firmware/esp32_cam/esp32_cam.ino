// SmartWaste AI - ESP32-CAM (AI Thinker, OV2640) firmware: camera stream + the two plate servos.
//
//   http://smartwaste-cam.local/status       JSON health (camera ok, Wi-Fi RSSI, heap, frames sent, servo angles)
//   http://smartwaste-cam.local/capture      one JPEG
//   http://smartwaste-cam.local:81/stream    MJPEG -> backend: "camera": "http://smartwaste-cam.local:81/stream"
//   POST http://smartwaste-cam.local/servo?id=<cmd id>&axis=rotation|tilt&angle=<deg>
//        -> {"id": "<cmd id>", "ok": true} once the move is done (commanded and timed: servos give no feedback)
//        -> {"id": "<cmd id>", "ok": false, "error": "..."} when refused; the backend then stops in ERROR
//
// The stream has its own server on port 81 because an MJPEG request occupies its server task.
// Wi-Fi credentials live in secrets.h (git-ignored): copy secrets.example.h.

#include <ESPmDNS.h>
#include <WiFi.h>
#include <math.h>

#include "driver/ledc.h"
#include "esp_camera.h"
#include "esp_http_server.h"
#include "secrets.h"

struct Axis;  // the Arduino builder puts its generated prototypes up here, before Axis is defined

#define HOSTNAME "smartwaste-cam"
#define BOUNDARY "frame"

// AI Thinker ESP32-CAM pin map
#define PWDN_GPIO_NUM 32
#define RESET_GPIO_NUM -1
#define XCLK_GPIO_NUM 0
#define SIOD_GPIO_NUM 26
#define SIOC_GPIO_NUM 27
#define Y9_GPIO_NUM 35
#define Y8_GPIO_NUM 34
#define Y7_GPIO_NUM 39
#define Y6_GPIO_NUM 36
#define Y5_GPIO_NUM 21
#define Y4_GPIO_NUM 19
#define Y3_GPIO_NUM 18
#define Y2_GPIO_NUM 5
#define VSYNC_GPIO_NUM 25
#define HREF_GPIO_NUM 23
#define PCLK_GPIO_NUM 22

static bool cameraOk = false;
static volatile uint32_t framesSent = 0;

static bool initCamera() {
  camera_config_t c = {};
  c.ledc_channel = LEDC_CHANNEL_0;  // XCLK uses LEDC timer 0: servos must use another timer
  c.ledc_timer = LEDC_TIMER_0;
  c.pin_d0 = Y2_GPIO_NUM;
  c.pin_d1 = Y3_GPIO_NUM;
  c.pin_d2 = Y4_GPIO_NUM;
  c.pin_d3 = Y5_GPIO_NUM;
  c.pin_d4 = Y6_GPIO_NUM;
  c.pin_d5 = Y7_GPIO_NUM;
  c.pin_d6 = Y8_GPIO_NUM;
  c.pin_d7 = Y9_GPIO_NUM;
  c.pin_xclk = XCLK_GPIO_NUM;
  c.pin_pclk = PCLK_GPIO_NUM;
  c.pin_vsync = VSYNC_GPIO_NUM;
  c.pin_href = HREF_GPIO_NUM;
  c.pin_sccb_sda = SIOD_GPIO_NUM;
  c.pin_sccb_scl = SIOC_GPIO_NUM;
  c.pin_pwdn = PWDN_GPIO_NUM;
  c.pin_reset = RESET_GPIO_NUM;
  c.xclk_freq_hz = 20000000;
  c.pixel_format = PIXFORMAT_JPEG;
  c.frame_size = FRAMESIZE_VGA;  // 640x480: the model uses 224 px, presence 160 px
  c.jpeg_quality = 12;
  c.fb_count = psramFound() ? 2 : 1;
  c.fb_location = psramFound() ? CAMERA_FB_IN_PSRAM : CAMERA_FB_IN_DRAM;
  c.grab_mode = CAMERA_GRAB_LATEST;  // never serve a stale frame
  return esp_camera_init(&c) == ESP_OK;
}

// --- Servos: 2x MG90S, rotation on GPIO 14, tilt on GPIO 13, powered by the 5 V rail, never by this board ---
// LEDC timer 1 and channels 2-3, driven through the IDF API: the camera XCLK owns timer 0 / channel 0.
#define SERVO_MODE LEDC_LOW_SPEED_MODE
#define SERVO_TIMER LEDC_TIMER_1
#define SERVO_RES_BITS 14
#define SERVO_PERIOD_US 20000  // 50 Hz
#define SERVO_MIN_US 500       // pulse at 0 deg (MG90S range 500-2400 us; real bin angles are calibrated in settings.json)
#define SERVO_MAX_US 2400      // pulse at 180 deg
#define SERVO_SPEED_DEG_S 600  // slew rate, MG90S top speed (user's choice 2026-12-11; 120 was gentler on the waste and the 5 V rail)
#define SERVO_SETTLE_MS 200    // the horn lags the last step a little
#define SERVO_FIRST_MS 700     // first move after boot starts from an unknown angle at full speed
#define TILT_LEVEL_DEG 90      // plate flat: must match "home.tilt" in config/settings.json
#define LEVEL_TOLERANCE_DEG 10

struct Axis {
  const char *name;
  int pin;
  ledc_channel_t channel;
  float minDeg, maxDeg;  // firmware limits: a wrong config never drives the plate into its end stops
  float pos;             // last commanded angle; NAN until the first command since boot (no position feedback)
};

static Axis rotationAxis = {"rotation", 14, LEDC_CHANNEL_2, 0, 180, NAN};
static Axis tiltAxis = {"tilt", 13, LEDC_CHANNEL_3, 30, 150, NAN};
static bool servoTimerOk = false;

// No pulse is sent at boot: the plate stays where it is until the backend homes it (no automatic movement).
// The signal pins are held low meanwhile so a floating line cannot make a servo twitch.
static void initServoTimer() {
  for (int pin : {rotationAxis.pin, tiltAxis.pin}) {
    pinMode(pin, OUTPUT);
    digitalWrite(pin, LOW);
  }
  ledc_timer_config_t t = {};
  t.speed_mode = SERVO_MODE;
  t.duty_resolution = (ledc_timer_bit_t)SERVO_RES_BITS;
  t.timer_num = SERVO_TIMER;
  t.freq_hz = 1000000 / SERVO_PERIOD_US;
  t.clk_cfg = LEDC_USE_APB_CLK;  // same 80 MHz source as the camera XCLK timer: no clock conflict
  servoTimerOk = ledc_timer_config(&t) == ESP_OK;
}

static uint32_t servoDuty(float deg) {
  float us = SERVO_MIN_US + (SERVO_MAX_US - SERVO_MIN_US) * deg / 180.0f;
  return (uint32_t)(us * (1 << SERVO_RES_BITS) / SERVO_PERIOD_US + 0.5f);
}

static bool writeServo(Axis &a, float deg, bool start) {
  if (start) {  // first pulse since boot (or after a failed write): configure the channel at the target duty
    ledc_channel_config_t c = {};
    c.gpio_num = a.pin;
    c.speed_mode = SERVO_MODE;
    c.channel = a.channel;
    c.timer_sel = SERVO_TIMER;
    c.duty = servoDuty(deg);
    return ledc_channel_config(&c) == ESP_OK;
  }
  return ledc_set_duty(SERVO_MODE, a.channel, servoDuty(deg)) == ESP_OK &&
         ledc_update_duty(SERVO_MODE, a.channel) == ESP_OK;
}

// Blocks until the move is done (about 1.3 s for 135 deg). Returns nullptr, or why the move was refused.
static const char *moveServo(Axis &a, float target) {
  if (!servoTimerOk) return "servo timer init failed";
  if (target < a.minDeg || target > a.maxDeg) return "angle outside firmware limits";
  if (&a == &rotationAxis && !(fabsf(tiltAxis.pos - TILT_LEVEL_DEG) <= LEVEL_TOLERANCE_DEG))
    return "plate not level: level the tilt before rotating";  // also true while the tilt angle is unknown
  if (&a == &tiltAxis && isnan(rotationAxis.pos) && fabsf(target - TILT_LEVEL_DEG) > LEVEL_TOLERANCE_DEG)
    return "rotation unknown since boot: reset (home) first";
  float from = a.pos;
  a.pos = NAN;  // unknown until this move completes
  if (isnan(from)) {
    if (!writeServo(a, target, true)) return "servo write failed";
    delay(SERVO_FIRST_MS);
  } else {
    uint32_t dur = (uint32_t)(fabsf(target - from) * 1000 / SERVO_SPEED_DEG_S), t0 = millis();
    for (uint32_t t = 0; t < dur; t = millis() - t0) {
      if (!writeServo(a, from + (target - from) * t / dur, false)) return "servo write failed";
      delay(10);
    }
    if (!writeServo(a, target, false)) return "servo write failed";
    delay(SERVO_SETTLE_MS);
  }
  a.pos = target;
  return nullptr;
}

static esp_err_t servoHandler(httpd_req_t *req) {
  char q[128], id[40] = "", axis[12] = "", angle[12] = "";
  const char *err = nullptr;
  bool parsed = httpd_req_get_url_query_str(req, q, sizeof q) == ESP_OK &&
                httpd_query_key_value(q, "id", id, sizeof id) == ESP_OK &&
                httpd_query_key_value(q, "axis", axis, sizeof axis) == ESP_OK &&
                httpd_query_key_value(q, "angle", angle, sizeof angle) == ESP_OK;
  for (const char *p = id; *p; p++)  // the id is echoed into JSON: accept only [A-Za-z0-9_-]
    if (!isalnum((unsigned char)*p) && *p != '-' && *p != '_') {
      id[0] = '\0';
      break;
    }
  char *end = nullptr;
  float target = strtof(angle, &end);
  Axis *a = !strcmp(axis, "rotation") ? &rotationAxis : !strcmp(axis, "tilt") ? &tiltAxis : nullptr;
  if (!parsed || !id[0]) err = "expected ?id=&axis=&angle=";
  else if (!a) err = "axis must be rotation or tilt";
  else if (end == angle || *end || !isfinite(target)) err = "angle must be a number";
  else err = moveServo(*a, target);
  Serial.printf("servo %s %s -> %s\n", axis, angle, err ? err : "ok");

  char out[160];
  if (err) snprintf(out, sizeof out, "{\"id\":\"%s\",\"ok\":false,\"error\":\"%s\"}", id, err);
  else snprintf(out, sizeof out, "{\"id\":\"%s\",\"ok\":true}", id);
  httpd_resp_set_type(req, "application/json");
  return httpd_resp_send(req, out, HTTPD_RESP_USE_STRLEN);
}

static void angleJson(char *buf, size_t n, float deg) {
  if (isnan(deg)) snprintf(buf, n, "null");
  else snprintf(buf, n, "%.1f", deg);
}

static esp_err_t statusHandler(httpd_req_t *req) {
  char buf[256], rot[12], tilt[12];
  angleJson(rot, sizeof rot, rotationAxis.pos);
  angleJson(tilt, sizeof tilt, tiltAxis.pos);
  snprintf(buf, sizeof buf,
           "{\"camera_ok\":%s,\"uptime_ms\":%lu,\"rssi\":%d,\"free_heap\":%u,\"psram\":%s,\"frames_sent\":%lu,"
           "\"servo_timer_ok\":%s,\"rotation\":%s,\"tilt\":%s}",
           cameraOk ? "true" : "false", (unsigned long)millis(), WiFi.RSSI(), (unsigned)ESP.getFreeHeap(),
           psramFound() ? "true" : "false", (unsigned long)framesSent, servoTimerOk ? "true" : "false", rot, tilt);
  httpd_resp_set_type(req, "application/json");
  return httpd_resp_send(req, buf, HTTPD_RESP_USE_STRLEN);
}

static esp_err_t captureHandler(httpd_req_t *req) {
  camera_fb_t *fb = cameraOk ? esp_camera_fb_get() : nullptr;
  if (!fb) {
    httpd_resp_send_500(req);
    return ESP_FAIL;
  }
  httpd_resp_set_type(req, "image/jpeg");
  esp_err_t r = httpd_resp_send(req, (const char *)fb->buf, fb->len);
  esp_camera_fb_return(fb);
  return r;
}

static esp_err_t streamHandler(httpd_req_t *req) {
  if (!cameraOk) {
    httpd_resp_send_500(req);
    return ESP_FAIL;
  }
  httpd_resp_set_type(req, "multipart/x-mixed-replace;boundary=" BOUNDARY);
  char part[96];
  while (true) {
    camera_fb_t *fb = esp_camera_fb_get();
    if (!fb) return ESP_FAIL;  // stream ends; the backend reconnects
    int len = snprintf(part, sizeof part, "\r\n--" BOUNDARY "\r\nContent-Type: image/jpeg\r\nContent-Length: %u\r\n\r\n",
                       (unsigned)fb->len);
    esp_err_t r = httpd_resp_send_chunk(req, part, len);
    if (r == ESP_OK) r = httpd_resp_send_chunk(req, (const char *)fb->buf, fb->len);
    esp_camera_fb_return(fb);
    if (r != ESP_OK) return r;  // client disconnected
    framesSent++;
  }
}

static void startServers() {
  httpd_config_t cfg = HTTPD_DEFAULT_CONFIG();
  httpd_handle_t ctrl = nullptr, stream = nullptr;
  httpd_uri_t status = {"/status", HTTP_GET, statusHandler, nullptr};
  httpd_uri_t capture = {"/capture", HTTP_GET, captureHandler, nullptr};
  httpd_uri_t streamUri = {"/stream", HTTP_GET, streamHandler, nullptr};
  httpd_uri_t servo = {"/servo", HTTP_POST, servoHandler, nullptr};  // POST: a browser prefetch never moves the plate
  if (httpd_start(&ctrl, &cfg) == ESP_OK) {
    httpd_register_uri_handler(ctrl, &status);
    httpd_register_uri_handler(ctrl, &capture);
    httpd_register_uri_handler(ctrl, &servo);
  }
  cfg.server_port = 81;
  cfg.ctrl_port += 1;
  if (httpd_start(&stream, &cfg) == ESP_OK) httpd_register_uri_handler(stream, &streamUri);
}

void setup() {
  Serial.begin(115200);
  cameraOk = initCamera();
  if (!cameraOk) Serial.println("camera init failed: check the ribbon cable and a 5 V supply of at least 1 A");
  initServoTimer();  // after the camera, which configures LEDC timer 0 for XCLK
  if (!servoTimerOk) Serial.println("servo LEDC timer init failed: every servo command will be refused");

  // Reason codes: 201 network not found, 15/204 wrong password, 202 auth refused, 2/3 AP dropped us
  WiFi.onEvent([](WiFiEvent_t, WiFiEventInfo_t info) {
    Serial.printf("Wi-Fi disconnected, reason %d\n", info.wifi_sta_disconnected.reason);
  }, ARDUINO_EVENT_WIFI_STA_DISCONNECTED);
  WiFi.setHostname(HOSTNAME);  // must precede WiFi.mode()
  WiFi.mode(WIFI_STA);
  WiFi.setSleep(false);  // power save adds stream latency and drops
  WiFi.setAutoReconnect(true);
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
  while (WiFi.status() != WL_CONNECTED && millis() < 20000) delay(250);
  if (WiFi.status() != WL_CONNECTED) {
    WiFi.setAutoReconnect(false);
    WiFi.disconnect();  // a scan cannot run while the station keeps retrying
    delay(200);
    int n = WiFi.scanNetworks();
    bool seen = false;
    for (int i = 0; i < n; i++)
      if (WiFi.SSID(i) == WIFI_SSID) {
        seen = true;
        Serial.printf("Wi-Fi failed: network seen at %d dBm, channel %d, security %d (below -80 dBm is too weak)\n",
                      WiFi.RSSI(i), WiFi.channel(i), WiFi.encryptionType(i));
      }
    if (!seen) Serial.printf("Wi-Fi failed: network not seen among %d networks (2.4 GHz? name in secrets.h?)\n", n);
    Serial.println("restarting");
    ESP.restart();
  }
  MDNS.begin(HOSTNAME);
  MDNS.addService("http", "tcp", 80);
  startServers();
  Serial.printf("ready: http://%s.local:81/stream  (http://%s:81/stream)\n", HOSTNAME,
                WiFi.localIP().toString().c_str());
}

void loop() {
  // Auto-reconnect handles short drops; after 30 s without Wi-Fi, reboot to a clean state.
  static uint32_t lostSince = 0;
  if (WiFi.status() == WL_CONNECTED) {
    lostSince = 0;
  } else if (!lostSince) {
    lostSince = millis();
  } else if (millis() - lostSince > 30000) {
    ESP.restart();
  }
  delay(1000);
}
