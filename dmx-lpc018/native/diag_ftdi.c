/*
 * diag_ftdi.c — 12-second hardware diagnostic for FT232R USB-to-DMX adapters on macOS.
 * Cycles through 4 transmit modes sending CH1..CH12 = 220 (CH5 = 0 on 7CH? Actually
 * CH1..4=255, CH6..12=255, CH5=0 so d001..d004 all light up brightly in BOTH 3CH and 7CH).
 *
 * Tests:
 *   1) OpenDMX TIOCSBRK  (250k 8N2, RTS=0, DTR=0)
 *   2) OpenDMX TIOCSBRK  (250k 8N2, RTS=1, DTR=0)
 *   3) Baud-Switch Break (90k 0x00 -> 250k 8N2, RTS=0)
 *   4) ENTTEC DMX USB Pro (0x7E Label-6 @ 115200 8N1)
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

static int set_speed(int fd, speed_t spd) {
  return ioctl(fd, IOSSIOSPEED, &spd);
}

static void set_lines(int fd, int rts, int dtr) {
  int st = 0;
  if (ioctl(fd, TIOCMGET, &st) == 0) {
    if (rts) st |= TIOCM_RTS; else st &= ~TIOCM_RTS;
    if (dtr) st |= TIOCM_DTR; else st &= ~TIOCM_DTR;
    ioctl(fd, TIOCMSET, &st);
  }
}

static void configure_raw(int fd, int stop2) {
  struct termios tty;
  tcgetattr(fd, &tty);
  cfmakeraw(&tty);
  tty.c_cflag &= ~(PARENB | CSIZE | CRTSCTS);
  tty.c_cflag |= (CS8 | CREAD | CLOCAL);
  if (stop2) tty.c_cflag |= CSTOPB;
  else tty.c_cflag &= ~CSTOPB;
  tty.c_cc[VMIN] = 0;
  tty.c_cc[VTIME] = 0;
  cfsetispeed(&tty, B115200);
  cfsetospeed(&tty, B115200);
  tcsetattr(fd, TCSANOW, &tty);
}

static void fill_test_frame(uint8_t dmx[512]) {
  memset(dmx, 0, 512);
  /* Match user's current addresses: d002, d009, d014, d511 */
  /* d002 (indices 1..7) — full white in 3CH & 7CH, CH5=0 (no strobe blackout) */
  dmx[1] = 255; dmx[2] = 255; dmx[3] = 255; dmx[4] = 255;
  /* d009 (indices 8..14) — full white in 3CH & 7CH */
  dmx[8] = 255; dmx[9] = 255; dmx[10] = 255; dmx[11] = 255;
  /* d014 (indices 13..19) — full white in 3CH & 7CH */
  dmx[13] = 255; dmx[14] = 255; dmx[15] = 255; dmx[16] = 255;
  /* d511 (indices 510..511 — only 2 channels exist at end of DMX512) */
  dmx[510] = 255; dmx[511] = 255;
}

static void send_opendmx_brk(int fd, const uint8_t dmx[512]) {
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

static void send_opendmx_baudbrk(int fd, const uint8_t dmx[512]) {
  uint8_t z = 0x00;
  uint8_t frame[513];
  frame[0] = 0x00;
  memcpy(&frame[1], dmx, 512);
  set_speed(fd, 90000);
  write(fd, &z, 1);
  tcdrain(fd);
  set_speed(fd, 250000);
  write(fd, frame, sizeof(frame));
  tcdrain(fd);
}

static void send_enttec_pro(int fd, const uint8_t dmx[512]) {
  uint8_t pkt[518];
  pkt[0] = 0x7E;
  pkt[1] = 0x06;
  pkt[2] = 513 & 0xFF;
  pkt[3] = (513 >> 8) & 0xFF;
  pkt[4] = 0x00;
  memcpy(&pkt[5], dmx, 512);
  pkt[517] = 0xE7;
  write(fd, pkt, sizeof(pkt));
}

int main(int argc, char **argv) {
  const char *port = (argc >= 2) ? argv[1] : "/dev/cu.usbserial-BH010LXL";
  printf("Opening %s ...\n", port);
  fflush(stdout);

  int fd = open(port, O_RDWR | O_NOCTTY | O_NONBLOCK);
  if (fd < 0) {
    printf("OPEN_ERR: %s\n", strerror(errno));
    return 1;
  }
  int flags = fcntl(fd, F_GETFL, 0);
  if (flags >= 0) fcntl(fd, F_SETFL, flags & ~O_NONBLOCK);

  uint8_t dmx[512], black[512];
  fill_test_frame(dmx);
  memset(black, 0, 512);

  /* TEST 1: OpenDMX TIOCSBRK, RTS=0, DTR=0 */
  configure_raw(fd, 1);
  int sp_rc = set_speed(fd, 250000);
  set_lines(fd, 0, 0);
  printf("\n[TEST 1/4] OpenDMX TIOCSBRK | 250k 8N2 | RTS=0 DTR=0 (IOSSIOSPEED=%d errno=%d)\n", sp_rc, sp_rc < 0 ? errno : 0);
  printf("           Running 3.0s — watch if ANY light turns on!\n");
  fflush(stdout);
  for (int i = 0; i < 100; i++) { send_opendmx_brk(fd, dmx); sleep_us(22000); }

  /* TEST 2: OpenDMX TIOCSBRK, RTS=1, DTR=0 */
  set_lines(fd, 1, 0);
  printf("\n[TEST 2/4] OpenDMX TIOCSBRK | 250k 8N2 | RTS=1 DTR=0\n");
  printf("           Running 3.0s — watch if ANY light turns on!\n");
  fflush(stdout);
  for (int i = 0; i < 100; i++) { send_opendmx_brk(fd, dmx); sleep_us(22000); }

  /* TEST 3: Baud-Switch Break, RTS=0, DTR=0 */
  set_lines(fd, 0, 0);
  printf("\n[TEST 3/4] Baud-Switch Break (90k -> 250k) | RTS=0 DTR=0\n");
  printf("           Running 3.0s — watch if ANY light turns on!\n");
  fflush(stdout);
  for (int i = 0; i < 90; i++) { send_opendmx_baudbrk(fd, dmx); sleep_us(22000); }

  /* TEST 4: ENTTEC DMX USB Pro @ 115200 8N1 */
  configure_raw(fd, 0);
  set_speed(fd, 115200);
  printf("\n[TEST 4/4] ENTTEC DMX USB Pro (0x7E Label-6) | 115200 8N1\n");
  printf("           Running 3.0s — watch if ANY light turns on!\n");
  fflush(stdout);
  for (int i = 0; i < 100; i++) { send_enttec_pro(fd, dmx); sleep_us(25000); }

  /* Clean blackout */
  configure_raw(fd, 1);
  set_speed(fd, 250000);
  set_lines(fd, 0, 0);
  send_opendmx_brk(fd, black);
  close(fd);
  printf("\nDone! Let me know which test number (1, 2, 3, 4, or none) lit them up,\n");
  printf("plus what the IOSSIOSPEED line printed.\n");
  return 0;
}
