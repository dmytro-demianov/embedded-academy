#ifndef TASK_H
#define TASK_H

#include <stdbool.h>
#include <stdint.h>

enum { BTN_DEBOUNCE_MS = 20, BTN_LONG_MS = 800 };

typedef enum { BTN_EV_NONE, BTN_EV_CLICK, BTN_EV_LONG } button_event_t;

typedef enum {
    BTN_IDLE,      /* отпущена */
    BTN_DOWN_WAIT, /* контакт замкнулся, ждём, что это не дребезг */
    BTN_HELD,      /* нажата */
    BTN_UP_WAIT,   /* контакт разомкнулся, ждём, что это не дребезг */
} button_state_t;

typedef struct {
    button_state_t state;
    uint32_t since;      /* когда начали ждать конца дребезга */
    uint32_t pressed_at; /* когда нажатие подтвердилось */
    bool long_sent;
} button_t;

void button_init(button_t *b);

/* Вызывать часто (например, раз в 1–5 мс). down — сырое состояние контакта.
 *   IDLE      --down-->                       DOWN_WAIT
 *   DOWN_WAIT --!down-->                      IDLE
 *   DOWN_WAIT --прошло 20 мс-->               HELD
 *   HELD      --!down-->                      UP_WAIT
 *   HELD      --800 мс с подтверждения-->     HELD, событие LONG (один раз)
 *   UP_WAIT   --down-->                       HELD
 *   UP_WAIT   --прошло 20 мс-->               IDLE, событие CLICK, если LONG не было
 * now_ms переполняется и начинается с нуля — автомат обязан это пережить. */
button_event_t button_update(button_t *b, bool down, uint32_t now_ms);

#endif
