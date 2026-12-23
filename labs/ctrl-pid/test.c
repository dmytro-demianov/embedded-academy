#include "../check.h"
#include "task.h"

#include <math.h>

static pid_ctrl_t pid;

static bool near(float got, float want, float tolerance, int line)
{
    bool ok = fabsf(got - want) <= tolerance; /* NaN сюда не пройдёт */
    if (check_report(ok)) {
        printf("    test.c:%d: получено %g, ожидалось %g ± %g\n", line, (double)got, (double)want,
               (double)tolerance);
    }
    return ok;
}
#define NEAR(got, want, tolerance) near((got), (want), (tolerance), __LINE__)

static void test_p(void)
{
    pid_init(&pid, 2.0f, 0.0f, 0.0f, -100.0f, 100.0f);
    NEAR(pid_update(&pid, 10.0f, 4.0f, 0.01f), 12.0f, 1e-4f);
    NEAR(pid_update(&pid, 4.0f, 10.0f, 0.01f), -12.0f, 1e-4f);
    NEAR(pid_update(&pid, 1000.0f, 0.0f, 0.01f), 100.0f, 0.0f);
    NEAR(pid_update(&pid, -1000.0f, 0.0f, 0.01f), -100.0f, 0.0f);
}

static void test_i(void)
{
    pid_init(&pid, 0.0f, 2.0f, 0.0f, -100.0f, 100.0f);
    NEAR(pid_update(&pid, 5.0f, 0.0f, 0.1f), 1.0f, 1e-4f);
    NEAR(pid_update(&pid, 5.0f, 0.0f, 0.1f), 2.0f, 1e-4f);
    NEAR(pid_update(&pid, 5.0f, 0.0f, 0.2f), 4.0f, 1e-4f); /* dt может меняться */
    pid_reset(&pid);
    NEAR(pid_update(&pid, 5.0f, 0.0f, 0.1f), 1.0f, 1e-4f);
}

static void test_d(void)
{
    pid_init(&pid, 0.0f, 0.0f, 1.0f, -100.0f, 100.0f);
    NEAR(pid_update(&pid, 0.0f, 50.0f, 0.1f), 0.0f, 1e-4f); /* предыдущего измерения нет */
    NEAR(pid_update(&pid, 0.0f, 51.0f, 0.1f), -10.0f, 1e-3f);
    NEAR(pid_update(&pid, 80.0f, 51.0f, 0.1f), 0.0f, 1e-4f); /* скачок уставки не даёт удара */
    pid_reset(&pid);
    NEAR(pid_update(&pid, 0.0f, 10.0f, 0.1f), 0.0f, 1e-4f);
}

static void check_windup(float sign)
{
    pid_init(&pid, 1.0f, 1.0f, 0.0f, -10.0f, 10.0f);
    for (int i = 0; i < 1000; i++) { /* 100 с упираемся в предел */
        NEAR(pid_update(&pid, sign * 100.0f, 0.0f, 0.1f), sign * 10.0f, 0.0f);
    }
    float out = 0.0f;
    for (int i = 0; i < 10; i++) { /* ошибка сменила знак: за секунду выход обязан развернуться */
        out = pid_update(&pid, 0.0f, sign * 5.0f, 0.1f);
    }
    CHECK(out * sign < 0.0f);
}

static void test_windup(void)
{
    check_windup(1.0f);
    check_windup(-1.0f);
}

/* Нагреватель: T' = (T_среды - T + 1.5 * мощность) / 20 с, мощность 0…100 % */
static void test_heater(void)
{
    const float dt = 0.1f;
    float temp = 20.0f, peak = 20.0f, power = 0.0f;
    pid_init(&pid, 8.0f, 0.5f, 2.0f, 0.0f, 100.0f);
    for (int i = 0; i < 6000; i++) {
        power = pid_update(&pid, 60.0f, temp, dt);
        if (!CHECK(power >= 0.0f && power <= 100.0f)) {
            return;
        }
        temp += (20.0f - temp + 1.5f * power) / 20.0f * dt;
        peak = temp > peak ? temp : peak;
    }
    NEAR(temp, 60.0f, 0.1f);
    NEAR(power, 26.7f, 0.5f); /* (60 - 20) / 1.5 — мощность, которая держит 60 °C */
    CHECK(peak < 62.0f);
}

int main(void)
{
    check_begin();
    RUN("пропорциональная часть и пределы", test_p);
    RUN("интегральная часть", test_i);
    RUN("дифференциальная часть", test_d);
    RUN("антивиндап", test_windup);
    RUN("нагреватель выходит на 60 °C", test_heater);
    return check_end();
}
