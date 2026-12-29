#define _POSIX_C_SOURCE 200809L
#include <errno.h>
#include <limits.h>
#include <poll.h>
#include <signal.h>
#include <stdatomic.h>
#include <stdint.h>
#include <string.h>
#include <sys/socket.h>
#include <sys/stat.h>
#include <sys/time.h>
#include <unistd.h>

// Blood's file metadata has mode bits but no uid or socket kind.
int bt_owned(const uint8_t *path, size_t len, int socket) {
    char name[PATH_MAX];
    if (!len || len >= sizeof name || memchr(path, 0, len)) return 0;
    memcpy(name, path, len);
    name[len] = 0;
    struct stat st;
    if (lstat(name, &st) || st.st_uid != getuid()) return 0;
    return socket ? S_ISSOCK(st.st_mode) : S_ISDIR(st.st_mode) && !(st.st_mode & 077);
}

static atomic_int stopped;
static void stop(int sig) { (void)sig; atomic_store(&stopped, 1); }

void bt_signals(void) {
    struct sigaction action = { .sa_handler = stop };
    sigemptyset(&action.sa_mask);
    sigaction(SIGTERM, &action, NULL);
    sigaction(SIGINT, &action, NULL);
}

void bt_stop(void) { stop(0); }
int bt_stopped(void) { return atomic_load(&stopped); }

int bt_ready(int fd, int ms) {
    struct pollfd p = { .fd = fd, .events = POLLIN };
    int n = poll(&p, 1, ms);
    return n < 0 && errno == EINTR ? 0 : n;
}

// Bound a stalled peer's time on a worker, including during shutdown.
int bt_timeout(int fd, int ms) {
    struct timeval t = { .tv_sec = ms / 1000, .tv_usec = (ms % 1000) * 1000 };
    return setsockopt(fd, SOL_SOCKET, SO_RCVTIMEO, &t, sizeof t) ||
           setsockopt(fd, SOL_SOCKET, SO_SNDTIMEO, &t, sizeof t);
}
