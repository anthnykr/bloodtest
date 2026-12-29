// POSIX transport for Chrome's private debugging pipe. The two child fds are
// the read and write ends of one full-duplex channel, never a listening port.
#define _GNU_SOURCE
#include <errno.h>
#include <fcntl.h>
#include <poll.h>
#include <signal.h>
#include <spawn.h>
#include <stdint.h>
#include <string.h>
#include <sys/socket.h>
#include <sys/wait.h>
#include <unistd.h>

extern char **environ;

typedef struct {
    int32_t pid, channel, errors, used;
    uint8_t log[2000];
} ChromePipe;

// Keep the sources of the spawn actions above the destination fds, even
// when the parent started with a closed standard stream.
static int channel(int pair[2]) {
#ifdef SOCK_CLOEXEC
    if (socketpair(AF_UNIX, SOCK_STREAM | SOCK_CLOEXEC, 0, pair)) return errno;
#else
    if (socketpair(AF_UNIX, SOCK_STREAM, 0, pair)) return errno;
#endif
    for (int i = 0; i < 2; i++) {
        if (pair[i] <= 4) {
            int fd = fcntl(pair[i], F_DUPFD_CLOEXEC, 5);
            if (fd < 0) return errno;
            close(pair[i]);
            pair[i] = fd;
        } else if (fcntl(pair[i], F_SETFD, FD_CLOEXEC) < 0) return errno;
    }
    return 0;
}

int32_t bt_pipe_start(ChromePipe *p, const char *args, size_t size) {
    char *argv[32];
    size_t count = 0;
    if (!size || args[size - 1]) return EINVAL;
    for (size_t i = 0; i < size; i += strlen(args + i) + 1) {
        if (count == 31) return E2BIG;
        argv[count++] = (char *)args + i;
    }
    argv[count] = NULL;

    posix_spawn_file_actions_t actions;
    int err = posix_spawn_file_actions_init(&actions);
    if (err) return err;
    int io[2] = {-1, -1}, log[2] = {-1, -1};
    pid_t pid;
    if (!(err = channel(io)) && !(err = channel(log)) &&
        !(err = posix_spawn_file_actions_addopen(&actions, 0, "/dev/null", O_RDWR, 0)) &&
        !(err = posix_spawn_file_actions_adddup2(&actions, 0, 1)) &&
        !(err = posix_spawn_file_actions_adddup2(&actions, log[1], 2)) &&
        !(err = posix_spawn_file_actions_adddup2(&actions, io[1], 3)) &&
        !(err = posix_spawn_file_actions_adddup2(&actions, io[1], 4))) {
        err = posix_spawnp(&pid, argv[0], &actions, NULL, argv, environ);
    }
    posix_spawn_file_actions_destroy(&actions);
    if (io[1] >= 0) close(io[1]);
    if (log[1] >= 0) close(log[1]);
    if (err) {
        if (io[0] >= 0) close(io[0]);
        if (log[0] >= 0) close(log[0]);
        return err;
    }
    p->pid = pid;
    p->channel = io[0];
    p->errors = log[0];
    return 0;
}

static void read_log(ChromePipe *p) {
    // Drain queued diagnostics, but don't let a noisy process starve CDP.
    uint8_t chunk[16384];
    for (int i = 0; i < 16; i++) {
        ssize_t n = recv(p->errors, chunk, sizeof chunk, MSG_DONTWAIT);
        if (n < 0 && (errno == EAGAIN || errno == EINTR)) return;
        if (n <= 0) {
            close(p->errors);
            p->errors = -1;
            return;
        }
        size_t take = (size_t)n > sizeof p->log ? sizeof p->log : (size_t)n;
        size_t keep = sizeof p->log - take;
        if ((size_t)p->used > keep) {
            memmove(p->log, p->log + p->used - keep, keep);
            p->used = keep;
        }
        memcpy(p->log + p->used, chunk + n - take, take);
        p->used += take;
    }
}

// One bounded I/O step. Zero means retry with a fresh timeout; negative
// means the pipe closed. Drain stderr alongside both reads and writes.
int64_t bt_pipe_io(ChromePipe *p, const uint8_t *out, size_t len,
                   uint8_t *in, size_t cap, int32_t timeout) {
    struct pollfd fds[] = {{p->channel, len ? POLLOUT : POLLIN, 0}, {p->errors, POLLIN, 0}};
    int ready = poll(fds, 2, timeout);
    if (ready < 0) return errno == EINTR ? 0 : -1;
    if (fds[1].revents) read_log(p);
    if (!fds[0].revents) return 0;
    ssize_t n = len ? send(p->channel, out, len, MSG_DONTWAIT | MSG_NOSIGNAL)
                    : recv(p->channel, in, cap, MSG_DONTWAIT);
    if (n < 0 && (errno == EINTR || errno == EAGAIN)) return 0;
    return n > 0 ? n : -1;
}

void bt_pipe_terminate(const ChromePipe *p) {
    kill(p->pid, SIGTERM);
}

// Reap after a graceful exit, or force termination at the caller's deadline.
int32_t bt_pipe_finish(ChromePipe *p, int32_t force) {
    if (force) kill(p->pid, SIGKILL);
    pid_t result;
    do result = waitpid(p->pid, NULL, force ? 0 : WNOHANG); while (result < 0 && errno == EINTR);
    if (!result) {
        if (p->errors >= 0) read_log(p);
        return 0;
    }
    close(p->channel);
    if (p->errors >= 0) close(p->errors);
    return 1;
}
