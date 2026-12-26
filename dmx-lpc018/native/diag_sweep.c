/*
 * diag_sweep.c — Walks channels CH1..CH7 individually on d500 (isolated, no overlap)
 * so we can confirm the exact 7CH channel map of the user's BETOPPER LPC018 firmware.
 * Uses the verified OpenDMX TIOCSBRK | RTS=0 | 250k 8N2 mode.
 */

#include <errno.h>
#include <fcntl.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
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

static void hold(int fd, const uint8_t dmx[512], int seconds) {
  int n = seconds * 33;
  for (int i = 0; i < n; i++) {
    send_frame(fd, dmx);
    sleep_us(22000);
  }
}

int main(int argc, char **argv) {
  const char *port = (argc >= 2) ? argv[1] : "/dev/cu.usbserial-BH010LXL";
  int addr = (argc >= 3) ? atoi(argv[2]) : 500;
  int base = addr - 1;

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
  printf("Channel map sweep on d%03d (2s each — write down what color/behavior you see):\n\n", addr);
  fflush(stdout);

  /* Step A: CH1=255 + CH2=255 */
  memset(dmx, 0, 512);
  dmx[base + 0] = 255; dmx[base + 1] = 255;
  printf("[1] CH1=255, CH2=255\n"); fflush(stdout);
  hold(fd, dmx, 2);

  /* Step B: CH1=255 + CH3=255 */
  memset(dmx, 0, 512);
  dmx[base + 0] = 255; dmx[base + 2] = 255;
  printf("[2] CH1=255, CH3=255\n"); fflush(stdout);
  hold(fd, dmx, 2);

  /* Step C: CH1=255 + CH4=255 */
  memset(dmx, 0, 512);
  dmx[base + 0] = 255; dmx[base + 3] = 255;
  printf("[3] CH1=255, CH4=255\n"); fflush(stdout);
  hold(fd, dmx, 2);

  /* Step D: CH1=255 + CH2=255 + CH3=255 + CH4=255 + CH5=180 (strobe?) */
  memset(dmx, 0, 512);
  dmx[base + 0] = 255; dmx[base + 1] = 255; dmx[base + 2] = 255; dmx[base + 3] = 255; dmx[base + 4] = 180;
  printf("[4] CH1..4=255, CH5=180\n"); fflush(stdout);
  hold(fd, dmx, 2);

  /* Step E: CH1=255 + CH2..4=0 + CH5=0 + CH6=80 (macro?) */
  memset(dmx, 0, 512);
  dmx[base + 0] = 255; dmx[base + 5] = 80;
  printf("[5] CH1=255, CH6=80\n"); fflush(stdout);
  hold(fd, dmx, 2);

  /* Step F: CH1=255, CH2=255, CH3=255, CH4=255, CH5=0 (all RGB + dimmer) */
  memset(dmx, 0, 512);
  dmx[base + 0] = 255; dmx[base + 1] = 255; dmx[base + 2] = 255; dmx[base + 3] = 255;
  printf("[6] CH1..4=255 (no strobe)\n"); fflush(stdout);
  hold(fd, dmx, 2);

  /* Blackout */
  memset(dmx, 0, 512);
  send_frame(fd, dmx);
  close(fd);
  printf("\nDone! Tell me what color/effect d%03d showed for steps 1-6.\n", addr);
  return 0;
}
