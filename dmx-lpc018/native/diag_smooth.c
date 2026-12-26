/*
 * diag_smooth.c — True ~42 Hz silky-smooth gamma-2.2 fade + rainbow wave test
 * for 4x BETOPPER LPC018 in 7CH mode (d001, d008, d015, d022).
 *
 * Key fixes vs diag_rgbw:
 *   1) Per-frame updates (1-unit resolution instead of -15 steps)
 *   2) Perceptual gamma 2.2 curve for even low-end dimming
 *   3) True ~40-44 Hz DMX refresh (no extra 22ms sleep stacked on top of 23ms tcdrain)
 */

#include <errno.h>
#include <fcntl.h>
#include <math.h>
#include <stdint.h>
#include <stdio.h>
#include <string.h>
#include <sys/ioctl.h>
#include <termios.h>
#include <time.h>
#include <unistd.h>
#include <IOKit/serial/ioss.h>

static void sleep_us(long us) {
  struct timespec ts = { us / 1000000L, (us % 1000000L) * 1000L };
  nanosleep(&ts, NULL);
}

static double now_sec(void) {
  struct timespec ts;
  clock_gettime(CLOCK_MONOTONIC, &ts);
  return (double)ts.tv_sec + (double)ts.tv_nsec * 1e-9;
}

static void send_frame(int fd, const uint8_t dmx[512]) {
  uint8_t frame[513];
  frame[0] = 0x00;
  memcpy(&frame[1], dmx, 512);
  ioctl(fd, TIOCSBRK);
  sleep_us(120);
  ioctl(fd, TIOCCBRK);
  sleep_us(16);
  write(fd, frame, sizeof(frame));
  tcdrain(fd);
  sleep_us(1000); /* short idle before next Break -> ~41-42 Hz continuous DMX */
}

static uint8_t gamma_u8(double x) {
  if (x <= 0.0) return 0;
  if (x >= 1.0) return 255;
  double g = pow(x, 2.2);
  int v = (int)lround(g * 255.0);
  if (v < 0) v = 0;
  if (v > 255) v = 255;
  return (uint8_t)v;
}

static void hsv_to_rgb(double h, double s, double v, uint8_t *r, uint8_t *g, uint8_t *b) {
  h = h - floor(h);
  double h6 = h * 6.0;
  int i = (int)floor(h6) % 6;
  double f = h6 - floor(h6);
  double p = v * (1.0 - s);
  double q = v * (1.0 - s * f);
  double t = v * (1.0 - s * (1.0 - f));
  double rr = 0, gg = 0, bb = 0;
  switch (i) {
    case 0: rr = v; gg = t; bb = p; break;
    case 1: rr = q; gg = v; bb = p; break;
    case 2: rr = p; gg = v; bb = t; break;
    case 3: rr = p; gg = q; bb = v; break;
    case 4: rr = t; gg = p; bb = v; break;
    case 5: rr = v; gg = p; bb = q; break;
  }
  *r = gamma_u8(rr);
  *g = gamma_u8(gg);
  *b = gamma_u8(bb);
}

static void set_lpc018_7ch(uint8_t dmx[512], int addr, uint8_t dim, uint8_t r, uint8_t g, uint8_t b) {
  int i = addr - 1;
  dmx[i + 0] = dim;
  dmx[i + 1] = r;
  dmx[i + 2] = g;
  dmx[i + 3] = b;
  dmx[i + 4] = 0;
  dmx[i + 5] = 0;
  dmx[i + 6] = 0;
}

int main(int argc, char **argv) {
  const char *port = (argc >= 2) ? argv[1] : "/dev/cu.usbserial-BH010LXL";
  int fd = open(port, O_RDWR | O_NOCTTY | O_NONBLOCK);
  if (fd < 0) {
    printf("OPEN_ERR: %s\n", strerror(errno));
    return 1;
  }
  int flags = fcntl(fd, F_GETFL, 0);
  if (flags >= 0) fcntl(fd, F_SETFL, flags & ~O_NONBLOCK);

  struct termios tty;
  tcgetattr(fd, &tty);
  cfmakeraw(&tty);
  tty.c_cflag &= ~(PARENB | CSIZE | CRTSCTS);
  tty.c_cflag |= (CS8 | CREAD | CLOCAL | CSTOPB);
  tty.c_cc[VMIN] = 0;
  tty.c_cc[VTIME] = 0;
  cfsetispeed(&tty, B115200);
  cfsetospeed(&tty, B115200);
  tcsetattr(fd, TCSANOW, &tty);

  speed_t spd = 250000;
  if (ioctl(fd, IOSSIOSPEED, &spd) != 0) {
    printf("SPEED_ERR: %s\n", strerror(errno));
    close(fd);
    return 1;
  }

  int st = 0;
  if (ioctl(fd, TIOCMGET, &st) == 0) {
    st &= ~(TIOCM_RTS | TIOCM_DTR);
    ioctl(fd, TIOCMSET, &st);
  }

  const int addrs[4] = { 1, 8, 15, 22 };
  uint8_t dmx[512];
  double t0;
  int frames = 0;

  /* 1) Silky gamma fade IN (3s) — keep CH1 dimmer at 255 and gamma-scale RGB OR scale dimmer */
  printf("[1/3] Gamma 2.2 fade IN (3s): d001=RED  d008=GREEN  d015=BLUE  d022=WHITE\n");
  fflush(stdout);
  t0 = now_sec();
  for (;;) {
    double t = (now_sec() - t0) / 3.0;
    if (t >= 1.0) break;
    uint8_t d = gamma_u8(t);
    memset(dmx, 0, 512);
    set_lpc018_7ch(dmx, 1,  d, 255, 0,   0);
    set_lpc018_7ch(dmx, 8,  d, 0,   255, 0);
    set_lpc018_7ch(dmx, 15, d, 0,   0,   255);
    set_lpc018_7ch(dmx, 22, d, 255, 255, 255);
    send_frame(fd, dmx);
    frames++;
  }

  /* 2) Smooth rainbow wave across all 4 lights (5s) */
  printf("[2/3] Smooth rainbow wave (5s)\n");
  fflush(stdout);
  double t1 = now_sec();
  for (;;) {
    double elapsed = now_sec() - t1;
    if (elapsed >= 5.0) break;
    double base_h = elapsed * 0.25;
    memset(dmx, 0, 512);
    for (int k = 0; k < 4; k++) {
      uint8_t r, g, b;
      hsv_to_rgb(base_h + k * 0.25, 1.0, 1.0, &r, &g, &b);
      set_lpc018_7ch(dmx, addrs[k], 255, r, g, b);
    }
    send_frame(fd, dmx);
    frames++;
  }

  /* 3) Silky gamma fade OUT (3s) */
  printf("[3/3] Gamma 2.2 fade OUT (3s) to blackout\n");
  fflush(stdout);
  double t2 = now_sec();
  for (;;) {
    double t = (now_sec() - t2) / 3.0;
    if (t >= 1.0) break;
    uint8_t d = gamma_u8(1.0 - t);
    memset(dmx, 0, 512);
    set_lpc018_7ch(dmx, 1,  d, 255, 0,   0);
    set_lpc018_7ch(dmx, 8,  d, 0,   255, 0);
    set_lpc018_7ch(dmx, 15, d, 0,   0,   255);
    set_lpc018_7ch(dmx, 22, d, 255, 255, 255);
    send_frame(fd, dmx);
    frames++;
  }

  double total = now_sec() - t0;
  memset(dmx, 0, 512);
  send_frame(fd, dmx);
  close(fd);
  printf("Done! Sent %d frames in %.2fs (%.1f Hz actual).\n", frames, total, frames / total);
  return 0;
}
