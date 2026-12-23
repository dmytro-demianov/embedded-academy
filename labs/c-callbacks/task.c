#include "task.h"

#include <string.h>

void bus_init(bus_t *bus)
{
    /* TODO */
}

bool bus_subscribe(bus_t *bus, uint8_t event, event_cb cb, void *ctx)
{
    return false; /* TODO */
}

bool bus_unsubscribe(bus_t *bus, uint8_t event, event_cb cb, void *ctx)
{
    return false; /* TODO: сдвигать остальные подписки не нужно — подумайте почему */
}

unsigned bus_publish(bus_t *bus, uint8_t event, int32_t value)
{
    return 0; /* TODO */
}

bool command_run(const command_t *table, size_t count, const char *name, int32_t arg, int32_t *result)
{
    return false; /* TODO: strcmp возвращает 0 при совпадении */
}
