/*
 * diag_single.c — Single-address USB-DMX test tool for FT232R adapters on macOS.
 * Turns ON only ONE target DMX address (bright white in both 3CH and 7CH,
 * CH5=0 to avoid 7CH Close-LED blackout) while cycling through 4 transmit modes.
 *
 * Usage:
 *   ./diag_single /dev/cu.usbserial-BH010LXL <address>
 * Example:
 *   ./diag_single /dev/cu.usbserial-BH010LXL 2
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

static void fill_single_addr(uint8_t dmx[512], int addr) {
  memset(dmx, 0, 512);
  int base = addr - 1;
  /* Set CH1..CH4 = 255 (covers 3CH RGB + 7CH Dimmer+RGB), leave CH5..CH7 = 0 */
  for (int i = 0; i < 4; i++) {
    if (base + i >= 0 && base + i < 512) {
      dmx[base + i] = 255;
    }
  }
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
  int addr = (argc >= 3) ? atoi(argv[2]) : 2;
  if (addr < 1 || addr > 512) {
    printf("ADDR_ERR: must be 1..512\n");
    return 1;
  }

  printf("Target: d%03d ONLY (all other lights should stay OFF)\n", addr);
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
  fill_single_addr(dmx, addr);
  memset(black, 0, 512);

  configure_raw(fd, 1);
  int sp_rc = set_speed(fd, 250000);
  int sp_err = (sp_rc < 0) ? errno : 0;
  printf("IOSSIOSPEED(250000)=%d errno=%d (%s)\n", sp_rc, sp_err, strerror(sp_err));
  fflush(stdout);

  /* Mode 1 */
  set_lines(fd, 0, 0);
  printf("[1/4] OpenDMX TIOCSBRK | RTS=0  (2.5s) -> d%03d WHITE\n", addr);
  fflush(stdout);
  for (int i = 0; i < 85; i++) { send_opendmx_brk(fd, dmx); sleep_us(22000); }

  /* Mode 2 */
  set_lines(fd, 1, 0);
  printf("[2/4] OpenDMX TIOCSBRK | RTS=1  (2.5s) -> d%03d WHITE\n", addr);
  fflush(stdout);
  for (int i = 0; i < 85; i++) { send_opendmx_brk(fd, dmx); sleep_us(22000); }

  /* Mode 3 */
  set_lines(fd, 0, 0);
  printf("[3/4] Baud-Switch Break (90k->250k) (2.5s) -> d%03d WHITE\n", addr);
  fflush(stdout);
  for (int i = 0; i < 75; i++) { send_opendmx_baudbrk(fd, dmx); sleep_us(22000); }

  /* Mode 4 */
  configure_raw(fd, 0);
  set_speed(fd, 115200);
  printf("[4/4] ENTTEC DMX USB Pro @ 115200 (2.5s) -> d%03d WHITE\n", addr);
  fflush(stdout);
  for (int i = 0; i < 85; i++) { send_enttec_pro(fd, dmx); sleep_us(25000); }

  /* Blackout */
  configure_raw(fd, 1);
  set_speed(fd, 250000);
  set_lines(fd, 0, 0);
  send_opendmx_brk(fd, black);
  close(fd);
  printf("Done. Report what d%03d did and the IOSSIOSPEED line.\n", addr);
  return 0;
}
