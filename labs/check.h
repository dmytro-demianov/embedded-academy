/* Мини-проверялка для лабораторных: CHECK, CHECK_EQ, CHECK_MEM, RUN и итог.
 * Подключается только из test.c. */
#ifndef LABS_CHECK_H
#define LABS_CHECK_H

#include <signal.h>
#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>
#include <stdio.h>
#include <string.h>
#include <unistd.h>

static int check_failed_tests, check_total_tests, check_errors;

enum { CHECK_MAX_PRINTED = 4, CHECK_TIMEOUT_S = 20 };

static inline bool check_report(bool ok)
{
    if (!ok) {
        check_errors++;
    }
    return !ok && check_errors <= CHECK_MAX_PRINTED;
}

static inline bool check_true(bool ok, const char *text, int line)
{
    if (check_report(ok)) {
        printf("    test.c:%d: не выполнено: %s\n", line, text);
    }
    return ok;
}

static inline bool check_eq(long long got, long long want, const char *text, int line)
{
    bool ok = got == want;
    if (check_report(ok)) {
        printf("    test.c:%d: %s = %lld (0x%llX), ожидалось %lld (0x%llX)\n", line, text,
               got, (unsigned long long)got, want, (unsigned long long)want);
    }
    return ok;
}

static inline bool check_mem(const void *got, const void *want, size_t n, const char *text, int line)
{
    const uint8_t *g = got;
    const uint8_t *w = want;
    for (size_t i = 0; i < n; i++) {
        if (g[i] != w[i]) {
            if (check_report(false)) {
                printf("    test.c:%d: %s: байт %zu = 0x%02X, ожидался 0x%02X\n", line, text, i, g[i], w[i]);
            }
            return false;
        }
    }
    return true;
}

static inline void check_run(const char *name, void (*test)(void))
{
    check_errors = 0;
    check_total_tests++;
    test();
    if (check_errors > CHECK_MAX_PRINTED) {
        printf("    … и ещё ошибок: %d\n", check_errors - CHECK_MAX_PRINTED);
    }
    if (check_errors != 0) {
        check_failed_tests++;
    }
    printf("%s  %s\n", check_errors != 0 ? "FAIL" : " OK ", name);
}

static inline void check_on_timeout(int sig)
{
    (void)sig;
    static const char msg[] = "FAIL  тест не завершился: похоже на бесконечный цикл\n";
    (void)!write(STDOUT_FILENO, msg, sizeof msg - 1);
    _exit(1);
}

static inline void check_begin(void)
{
    setvbuf(stdout, NULL, _IONBF, 0); /* вывод не потеряется, если программа упадёт */
    signal(SIGALRM, check_on_timeout);
    alarm(CHECK_TIMEOUT_S);
}

static inline int check_end(void)
{
    printf("\n%d из %d тестов пройдено\n", check_total_tests - check_failed_tests, check_total_tests);
    return check_failed_tests != 0;
}

/* Все проверки возвращают bool: if (!CHECK(p != NULL)) return; */
#define CHECK(cond) check_true((cond), #cond, __LINE__)
#define CHECK_EQ(got, want) check_eq((long long)(got), (long long)(want), #got, __LINE__)
#define CHECK_MEM(got, want, n) check_mem((got), (want), (n), #got, __LINE__)
#define RUN(name, test) check_run((name), (test))

#endif
