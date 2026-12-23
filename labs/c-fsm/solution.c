#include "task.h"

void button_init(button_t *b)
{
    *b = (button_t){.state = BTN_IDLE};
}

button_event_t button_update(button_t *b, bool down, uint32_t now_ms)
{
    switch (b->state) {
    case BTN_IDLE:
        if (down) {
            b->state = BTN_DOWN_WAIT;
            b->since = now_ms;
        }
        break;

    case BTN_DOWN_WAIT:
        if (!down) {
            b->state = BTN_IDLE;
        } else if (now_ms - b->since >= BTN_DEBOUNCE_MS) {
            b->state = BTN_HELD;
            b->pressed_at = now_ms;
            b->long_sent = false;
        }
        break;

    case BTN_HELD:
        if (!down) {
            b->state = BTN_UP_WAIT;
            b->since = now_ms;
        } else if (!b->long_sent && now_ms - b->pressed_at >= BTN_LONG_MS) {
            b->long_sent = true;
            return BTN_EV_LONG;
        }
        break;

    case BTN_UP_WAIT:
        if (down) {
            b->state = BTN_HELD;
        } else if (now_ms - b->since >= BTN_DEBOUNCE_MS) {
            b->state = BTN_IDLE;
            return b->long_sent ? BTN_EV_NONE : BTN_EV_CLICK;
        }
        break;
    }
    return BTN_EV_NONE;
}
