#ifndef TASK_H
#define TASK_H

#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

/* --- Шина событий: до BUS_SLOTS подписок, без malloc --- */
enum { BUS_SLOTS = 4 };

typedef void (*event_cb)(uint8_t event, int32_t value, void *ctx);

typedef struct {
    event_cb cb; /* NULL — место свободно */
    void *ctx;
    uint8_t event;
} subscription_t;

typedef struct {
    subscription_t slots[BUS_SLOTS];
} bus_t;

void bus_init(bus_t *bus);
/* Занять первое свободное место. false: cb == NULL, мест нет
 * или точно такая подписка (event, cb, ctx) уже есть */
bool bus_subscribe(bus_t *bus, uint8_t event, event_cb cb, void *ctx);
/* false — такой подписки нет */
bool bus_unsubscribe(bus_t *bus, uint8_t event, event_cb cb, void *ctx);
/* Вызвать подписчиков события в порядке мест. Вернуть число вызовов.
 * Обработчик вправе отписаться прямо во время вызова. */
unsigned bus_publish(bus_t *bus, uint8_t event, int32_t value);

/* --- Таблица команд --- */
typedef int32_t (*command_fn)(int32_t arg);

typedef struct {
    const char *name;
    command_fn run;
} command_t;

/* Найти команду по имени и выполнить: результат в *result. Не нашли — false, *result не менять */
bool command_run(const command_t *table, size_t count, const char *name, int32_t arg, int32_t *result);

#endif
