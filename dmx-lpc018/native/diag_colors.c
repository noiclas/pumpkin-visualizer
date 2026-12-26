/*
 * diag_colors.c — 10-second simultaneous 4-light color + 3CH/7CH detector.
 * Uses the verified OpenDMX TIOCSBRK | RTS=0 | 250k 8N2 mode.
 *
 * Addresses: d002, d009, d014, d500
 *   Phase 1 (5s) — 3CH mapping:
 *     If lights are 3CH: d002=RED, d009=GREEN, d014=BLUE, d500=WHITE
 *     If lights are 7CH: d002=OFF, d009=OFF,   d014=OFF,  d500=YELLOW
 *   Phase 2 (5s) — 7CH mapping:
 *     If lights are 7CH: d002=RED, d009=GREEN, d014=BLUE, d500=WHITE
 *     If lights are 3CH: d002=YELLOW, d009=YELLOW, d014=RED, d500=WHITE
 */

#include <errno.h>
#include <fcntl.h>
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

static void send_frame(int fd, const uint8_t dmx[512]) {
  uint8_t frame[513];
  frame[0] = 0x00;
  memcpy(&frame[1], dmx, 512);
  ioctl(fd, TIOCSBRK);
  sleep_us(150);
  ioctl(fd, TIOCCBRK);
  sleep_us(20);
  write(fd, frame, sizeof(frame));
  tcdrain(fd);
}

static void set_3ch(uint8_t dmx[512], int addr, uint8_t r, uint8_t g, uint8_t b) {
  int i = addr - 1;
  dmx[i + 0] = r;
  dmx[i + 1] = g;
  dmx[i + 2] = b;
}

static void set_7ch(uint8_t dmx[512], int addr, uint8_t d, uint8_t r, uint8_t g, uint8_t b) {
  int i = addr - 1;
  dmx[i + 0] = d;
  dmx[i + 1] = r;
  dmx[i + 2] = g;
  dmx[i + 3] = b;
  dmx[i + 4] = 0; /* strobe off */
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

  uint8_t dmx[512];

  /* Phase 1: 3CH mapping */
  memset(dmx, 0, 512);
  set_3ch(dmx, 2,   255, 0,   0);   /* RED */
  set_3ch(dmx, 9,   0,   255, 0);   /* GREEN */
  set_3ch(dmx, 14,  0,   0,   255); /* BLUE */
  set_3ch(dmx, 500, 255, 255, 255); /* WHITE */
  printf("[PHASE 1 / 5s] 3CH test -> expect d002=RED  d009=GREEN  d014=BLUE  d500=WHITE\n");
  fflush(stdout);
  for (int i = 0; i < 165; i++) { send_frame(fd, dmx); sleep_us(22000); }

  /* Phase 2: 7CH mapping */
  memset(dmx, 0, 512);
  set_7ch(dmx, 2,   255, 255, 0,   0);   /* RED */
  set_7ch(dmx, 9,   255, 0,   255, 0);   /* GREEN */
  set_7ch(dmx, 14,  255, 0,   0,   255); /* BLUE */
  set_7ch(dmx, 500, 255, 255, 255, 255); /* WHITE */
  printf("[PHASE 2 / 5s] 7CH test -> expect d002=RED  d009=GREEN  d014=BLUE  d500=WHITE\n");
  fflush(stdout);
  for (int i = 0; i < 165; i++) { send_frame(fd, dmx); sleep_us(22000); }

  /* Clean blackout */
  memset(dmx, 0, 512);
  send_frame(fd, dmx);
  close(fd);
  printf("Done! Tell me which phase (1 or 2) gave RED, GREEN, BLUE, WHITE.\n");
  return 0;
}
