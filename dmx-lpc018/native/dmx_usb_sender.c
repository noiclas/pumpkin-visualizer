/*
 * dmx_usb_sender.c — Zero-dependency native macOS USB-to-DMX512 transmitter
 *
 * Supports the two standard classes of USB-to-DMX adapters on macOS:
 *   1) "opendmx"    — FTDI FT232R / ENTTEC Open DMX / CH340 / CP2102 / PL2303
 *                     USB-to-RS485 XLR cables: 250,000 baud 8N2 via macOS
 *                     IOSSIOSPEED + TIOCSBRK (130 us Break) + TIOCCBRK (20 us MAB)
 *                     + 0x00 Start Code + 512 channel bytes @ 40 Hz.
 *   2) "enttec-pro" — ENTTEC DMX USB Pro / DMXKing ultraDMX / buffered adapters:
 *                     0x7E framed Label-6 DMX packet (518 bytes) @ 40 Hz.
 *
 * Reads raw 512-byte DMX universe frames from stdin non-blockingly and always
 * transmits the most recent complete 512-byte frame with zero queue latency.
 */

#include <errno.h>
#include <fcntl.h>
#include <signal.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/ioctl.h>
#include <sys/select.h>
#include <termios.h>
#include <time.h>
#include <unistd.h>
#include <IOKit/serial/ioss.h>

static volatile sig_atomic_t g_running = 1;

static void handle_sig(int sig) {
  (void)sig;
  g_running = 0;
}

static void sleep_us(long us) {
  struct timespec ts;
  ts.tv_sec = us / 1000000L;
  ts.tv_nsec = (us % 1000000L) * 1000L;
  nanosleep(&ts, NULL);
}

static int configure_port(int fd, int is_pro, int rts_high) {
  struct termios tty;
  if (tcgetattr(fd, &tty) != 0) return -1;

  cfmakeraw(&tty);
  tty.c_cflag &= ~(PARENB | CSIZE | CRTSCTS);
  tty.c_cflag |= (CS8 | CREAD | CLOCAL);
  if (!is_pro) {
    tty.c_cflag |= CSTOPB; /* DMX512 requires 2 stop bits (8N2) */
  } else {
    tty.c_cflag &= ~CSTOPB;
  }
  tty.c_cc[VMIN] = 0;
  tty.c_cc[VTIME] = 0;

  cfsetispeed(&tty, B115200);
  cfsetospeed(&tty, B115200);
  if (tcsetattr(fd, TCSANOW, &tty) != 0) return -1;

  speed_t speed = is_pro ? 115200 : 250000;
  if (ioctl(fd, IOSSIOSPEED, &speed) == -1 && !is_pro) {
    return -2;
  }

  /* Set RS-485 DE/RE direction lines (standard FTDI Open-DMX uses RTS=0 for TX) */
  int status = 0;
  if (ioctl(fd, TIOCMGET, &status) == 0) {
    if (rts_high) status |= TIOCM_RTS;
    else status &= ~TIOCM_RTS;
    status &= ~TIOCM_DTR;
    ioctl(fd, TIOCMSET, &status);
  }

  tcflush(fd, TCIOFLUSH);
  return 0;
}

static int send_dmx_frame(int fd, const uint8_t dmx[512], int is_pro) {
  if (is_pro) {
    uint8_t pkt[518];
    const uint16_t payload_len = 513; /* 1 start code + 512 channels */
    pkt[0] = 0x7E;
    pkt[1] = 0x06; /* Label 6: Output Only Send DMX Packet Request */
    pkt[2] = (uint8_t)(payload_len & 0xFF);
    pkt[3] = (uint8_t)((payload_len >> 8) & 0xFF);
    pkt[4] = 0x00; /* DMX512 Start Code */
    memcpy(&pkt[5], dmx, 512);
    pkt[517] = 0xE7;
    ssize_t wr = write(fd, pkt, sizeof(pkt));
    return (wr == (ssize_t)sizeof(pkt)) ? 0 : -1;
  } else {
    uint8_t frame[513];
    frame[0] = 0x00; /* DMX512 Start Code */
    memcpy(&frame[1], dmx, 512);

    /* DMX512-A Break (>= 88 us) + Mark After Break (>= 8 us) */
    if (ioctl(fd, TIOCSBRK) == -1) return -1;
    sleep_us(135);
    if (ioctl(fd, TIOCCBRK) == -1) return -1;
    sleep_us(20);

    ssize_t wr = write(fd, frame, sizeof(frame));
    if (wr != (ssize_t)sizeof(frame)) return -1;
    tcdrain(fd);
    return 0;
  }
}

int main(int argc, char **argv) {
  if (argc < 2) {
    fprintf(stderr, "Usage: %s </dev/cu.usbserial-...> [opendmx|enttec-pro] [--rts-high]\n", argv[0]);
    return 2;
  }
  const char *dev_path = argv[1];
  int is_pro = (argc >= 3 && strcmp(argv[2], "enttec-pro") == 0) ? 1 : 0;
  int rts_high = 0;
  for (int i = 2; i < argc; i++) {
    if (strcmp(argv[i], "--rts-high") == 0) rts_high = 1;
  }

  signal(SIGINT, handle_sig);
  signal(SIGTERM, handle_sig);
  signal(SIGPIPE, SIG_IGN);

  int fd = open(dev_path, O_RDWR | O_NOCTTY | O_NONBLOCK);
  if (fd < 0) {
    fprintf(stderr, "OPEN_ERR: %s (%s)\n", dev_path, strerror(errno));
    return 1;
  }
  int flags = fcntl(fd, F_GETFL, 0);
  if (flags >= 0) fcntl(fd, F_SETFL, flags & ~O_NONBLOCK);

  int cfg_rc = configure_port(fd, is_pro, rts_high);
  if (cfg_rc != 0) {
    fprintf(stderr, "CFG_ERR: code=%d (%s)\n", cfg_rc, strerror(errno));
    close(fd);
    return 1;
  }

  /* Put stdin into non-blocking mode to drain freshest 512-byte frames */
  int in_flags = fcntl(STDIN_FILENO, F_GETFL, 0);
  if (in_flags >= 0) fcntl(STDIN_FILENO, F_SETFL, in_flags | O_NONBLOCK);

  fprintf(stdout, "READY %s %s rts=%d\n", dev_path, is_pro ? "enttec-pro" : "opendmx", rts_high);
  fflush(stdout);

  uint8_t dmx[512];
  memset(dmx, 0, sizeof(dmx));
  uint8_t accum[512];
  size_t accum_len = 0;
  int stdin_eof = 0;

  while (g_running && !stdin_eof) {
    /* Wait up to 25 ms (40 Hz DMX refresh) or wake early when new frame arrives */
    fd_set rfds;
    FD_ZERO(&rfds);
    FD_SET(STDIN_FILENO, &rfds);
    struct timeval tv;
    tv.tv_sec = 0;
    tv.tv_usec = 25000;
    int sel = select(STDIN_FILENO + 1, &rfds, NULL, NULL, &tv);
    if (sel > 0 && FD_ISSET(STDIN_FILENO, &rfds)) {
      uint8_t buf[4096];
      for (;;) {
        ssize_t n = read(STDIN_FILENO, buf, sizeof(buf));
        if (n > 0) {
          size_t off = 0;
          while (off < (size_t)n) {
            size_t need = 512 - accum_len;
            size_t take = ((size_t)n - off < need) ? ((size_t)n - off) : need;
            memcpy(&accum[accum_len], &buf[off], take);
            accum_len += take;
            off += take;
            if (accum_len == 512) {
              memcpy(dmx, accum, 512);
              accum_len = 0;
            }
          }
        } else if (n == 0) {
          stdin_eof = 1;
          break;
        } else {
          if (errno == EAGAIN || errno == EWOULDBLOCK || errno == EINTR) break;
          stdin_eof = 1;
          break;
        }
      }
    }

    if (send_dmx_frame(fd, dmx, is_pro) != 0) {
      fprintf(stderr, "TX_ERR: %s\n", strerror(errno));
      break;
    }
    /* Small pacing floor so rapid stdin bursts never exceed ~44 Hz DMX rate */
    sleep_us(22000);
  }

  /* Transmit final blackout frame on clean shutdown */
  memset(dmx, 0, sizeof(dmx));
  send_dmx_frame(fd, dmx, is_pro);
  close(fd);
  return 0;
}
