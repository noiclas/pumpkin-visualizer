/*
 * diag_rgbw.c — Verified 7CH RGBW verification for BETOPPER LPC018 x4
 * Addresses: d001 (1-7), d008 (8-14), d015 (15-21), d022 (22-28)
 * Mode: OpenDMX TIOCSBRK | RTS=0 | 250k 8N2 (confirmed working on hardware)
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

static void set_lpc018_7ch(uint8_t dmx[512], int addr, uint8_t dim, uint8_t r, uint8_t g, uint8_t b) {
  int i = addr - 1;
  dmx[i + 0] = dim;
  dmx[i + 1] = r;
  dmx[i + 2] = g;
  dmx[i + 3] = b;
  dmx[i + 4] = 0; /* strobe off */
  dmx[i + 5] = 0; /* macro off */
  dmx[i + 6] = 0; /* macro speed 0 */
}

static void hold(int fd, const uint8_t dmx[512], int ms) {
  int n = ms / 30;
  for (int i = 0; i < n; i++) {
    send_frame(fd, dmx);
    sleep_us(22000);
  }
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
  const int addrs[4] = { 1, 8, 15, 22 };

  printf("[1/3] One-by-one chase: d001 -> d008 -> d015 -> d022\n");
  fflush(stdout);
  for (int k = 0; k < 4; k++) {
    memset(dmx, 0, 512);
    set_lpc018_7ch(dmx, addrs[k], 255,
      k == 0 ? 255 : (k == 3 ? 255 : 0),
      k == 1 ? 255 : (k == 3 ? 255 : 0),
      k == 2 ? 255 : (k == 3 ? 255 : 0));
    hold(fd, dmx, 1000);
  }

  printf("[2/3] All 4 together (4s): d001=RED  d008=GREEN  d015=BLUE  d022=WHITE\n");
  fflush(stdout);
  memset(dmx, 0, 512);
  set_lpc018_7ch(dmx, 1,  255, 255, 0,   0);
  set_lpc018_7ch(dmx, 8,  255, 0,   255, 0);
  set_lpc018_7ch(dmx, 15, 255, 0,   0,   255);
  set_lpc018_7ch(dmx, 22, 255, 255, 255, 255);
  hold(fd, dmx, 4000);

  printf("[3/3] Smooth fade to blackout\n");
  fflush(stdout);
  for (int d = 255; d >= 0; d -= 15) {
    memset(dmx, 0, 512);
    set_lpc018_7ch(dmx, 1,  (uint8_t)d, 255, 0,   0);
    set_lpc018_7ch(dmx, 8,  (uint8_t)d, 0,   255, 0);
    set_lpc018_7ch(dmx, 15, (uint8_t)d, 0,   0,   255);
    set_lpc018_7ch(dmx, 22, (uint8_t)d, 255, 255, 255);
    hold(fd, dmx, 60);
  }

  memset(dmx, 0, 512);
  send_frame(fd, dmx);
  close(fd);
  printf("Done!\n");
  return 0;
}
