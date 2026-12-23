#include "../check.h"
#include "task.h"

static button_t btn;
static uint32_t now;
static int clicks, longs;

static void start(uint32_t at)
{
    button_init(&btn);
    now = at;
    clicks = longs = 0;
}

/* Держать контакт в одном состоянии ms миллисекунд, опрос каждую миллисекунду */
static void hold(bool down, uint32_t ms)
{
    for (uint32_t i = 0; i < ms; i++) {
        button_event_t ev = button_update(&btn, down, now++);
        clicks += ev == BTN_EV_CLICK;
        longs += ev == BTN_EV_LONG;
    }
}

static void test_click(void)
{
    start(0);
    hold(true, 100);
    CHECK_EQ(clicks, 0); /* клик — после отпускания */
    hold(false, 100);
    CHECK_EQ(clicks, 1);
    CHECK_EQ(longs, 0);
}

static void test_bounce(void)
{
    start(1000);
    for (int i = 0; i < 10; i++) { /* дребезг короче порога нажатием не считается */
        hold(true, 3);
        hold(false, 2);
    }
    CHECK_EQ(clicks, 0);
    CHECK_EQ(btn.state, BTN_IDLE);
    hold(true, 100);
    for (int i = 0; i < 5; i++) {
        hold(false, 4);
        hold(true, 3);
    }
    hold(false, 100);
    CHECK_EQ(clicks, 1);
}

static void test_long(void)
{
    start(0);
    hold(true, BTN_DEBOUNCE_MS + BTN_LONG_MS);
    CHECK_EQ(longs, 0);
    hold(true, 5);
    CHECK_EQ(longs, 1);
    hold(true, 3000);
    CHECK_EQ(longs, 1);
    hold(false, 100);
    CHECK_EQ(clicks, 0);
    hold(true, 50); /* следующее нажатие — снова обычный клик */
    hold(false, 50);
    CHECK_EQ(clicks, 1);
}

static void test_long_with_bounce(void)
{
    start(0);
    hold(true, 500);
    hold(false, 5); /* помеха посреди удержания не обнуляет отсчёт */
    hold(true, 400);
    CHECK_EQ(longs, 1);
}

static void test_wraparound(void)
{
    start(UINT32_MAX - 10); /* счётчик переполнится во время подавления дребезга */
    hold(true, 100);
    hold(false, 100);
    CHECK_EQ(clicks, 1);
    CHECK_EQ(longs, 0);
    start(UINT32_MAX - 400); /* …и во время длинного нажатия */
    hold(true, 900);
    CHECK_EQ(longs, 1);
}

int main(void)
{
    check_begin();
    RUN("короткое нажатие", test_click);
    RUN("дребезг", test_bounce);
    RUN("длинное нажатие", test_long);
    RUN("помеха во время удержания", test_long_with_bounce);
    RUN("переполнение счётчика времени", test_wraparound);
    return check_end();
}
