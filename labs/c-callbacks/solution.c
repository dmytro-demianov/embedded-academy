#include "task.h"

#include <string.h>

void bus_init(bus_t *bus)
{
    *bus = (bus_t){0};
}

static subscription_t *find(bus_t *bus, uint8_t event, event_cb cb, void *ctx)
{
    for (size_t i = 0; i < BUS_SLOTS; i++) {
        subscription_t *s = &bus->slots[i];
        if (s->cb == cb && s->event == event && s->ctx == ctx) {
            return s;
        }
    }
    return NULL;
}

bool bus_subscribe(bus_t *bus, uint8_t event, event_cb cb, void *ctx)
{
    if (cb == NULL || find(bus, event, cb, ctx) != NULL) {
        return false;
    }
    for (size_t i = 0; i < BUS_SLOTS; i++) {
        if (bus->slots[i].cb == NULL) {
            bus->slots[i] = (subscription_t){.cb = cb, .ctx = ctx, .event = event};
            return true;
        }
    }
    return false;
}

bool bus_unsubscribe(bus_t *bus, uint8_t event, event_cb cb, void *ctx)
{
    if (cb == NULL) {
        return false;
    }
    subscription_t *s = find(bus, event, cb, ctx);
    if (s == NULL) {
        return false;
    }
    s->cb = NULL; /* места не сдвигаются, поэтому обход в bus_publish никого не пропустит */
    return true;
}

unsigned bus_publish(bus_t *bus, uint8_t event, int32_t value)
{
    unsigned calls = 0;
    for (size_t i = 0; i < BUS_SLOTS; i++) {
        const subscription_t *s = &bus->slots[i];
        if (s->cb != NULL && s->event == event) {
            s->cb(event, value, s->ctx);
            calls++;
        }
    }
    return calls;
}

bool command_run(const command_t *table, size_t count, const char *name, int32_t arg, int32_t *result)
{
    for (size_t i = 0; i < count; i++) {
        if (strcmp(table[i].name, name) == 0) {
            *result = table[i].run(arg);
            return true;
        }
    }
    return false;
}
