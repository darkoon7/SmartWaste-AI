// SmartWaste AI - ESP32-CAM (AI Thinker, OV2640) camera firmware. Camera only: actuators come
// later, once this stream is stable for hours.
//
//   http://smartwaste-cam.local/status       JSON health (camera ok, Wi-Fi RSSI, heap, frames sent)
//   http://smartwaste-cam.local/capture      one JPEG
//   http://smartwaste-cam.local:81/stream    MJPEG -> backend: "camera": "http://smartwaste-cam.local:81/stream"
//
// The stream has its own server on port 81 because an MJPEG request occupies its server task.
// Wi-Fi credentials live in secrets.h (git-ignored): copy secrets.example.h.

#include <ESPmDNS.h>
#include <WiFi.h>

#include "esp_camera.h"
#include "esp_http_server.h"
#include "secrets.h"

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

static esp_err_t statusHandler(httpd_req_t *req) {
  char buf[192];
  snprintf(buf, sizeof buf,
           "{\"camera_ok\":%s,\"uptime_ms\":%lu,\"rssi\":%d,\"free_heap\":%u,\"psram\":%s,\"frames_sent\":%lu}",
           cameraOk ? "true" : "false", (unsigned long)millis(), WiFi.RSSI(), (unsigned)ESP.getFreeHeap(),
           psramFound() ? "true" : "false", (unsigned long)framesSent);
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
  if (httpd_start(&ctrl, &cfg) == ESP_OK) {
    httpd_register_uri_handler(ctrl, &status);
    httpd_register_uri_handler(ctrl, &capture);
  }
  cfg.server_port = 81;
  cfg.ctrl_port += 1;
  if (httpd_start(&stream, &cfg) == ESP_OK) httpd_register_uri_handler(stream, &streamUri);
}

void setup() {
  Serial.begin(115200);
  cameraOk = initCamera();
  if (!cameraOk) Serial.println("camera init failed: check the ribbon cable and a 5 V supply of at least 1 A");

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
