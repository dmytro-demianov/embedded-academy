#include "../check.h"
#include "task.h"

enum { EV_BUTTON = 1, EV_TEMP = 2 };

typedef struct {
    int calls;
    int32_t last;
} counter_t;

static bus_t bus;
static char order[8];
static size_t order_len;

static void count(uint8_t event, int32_t value, void *ctx)
{
    (void)event;
    counter_t *c = ctx;
    c->calls++;
    c->last = value;
}

static void note(uint8_t event, int32_t value, void *ctx)
{
    (void)event;
    (void)value;
    order[order_len++ % sizeof order] = *(const char *)ctx;
}

static void once(uint8_t event, int32_t value, void *ctx)
{
    count(event, value, ctx);
    bus_unsubscribe(&bus, event, once, ctx);
}

static void test_context(void)
{
    counter_t button = {0}, temp = {0};
    bus_init(&bus);
    CHECK(bus_subscribe(&bus, EV_BUTTON, count, &button));
    CHECK(bus_subscribe(&bus, EV_TEMP, count, &temp)); /* та же функция, другой контекст */
    CHECK_EQ(bus_publish(&bus, EV_TEMP, -40), 1);
    CHECK_EQ(temp.calls, 1);
    CHECK_EQ(temp.last, -40);
    CHECK_EQ(button.calls, 0);
    CHECK_EQ(bus_publish(&bus, 77, 0), 0);
}

static void test_limits(void)
{
    counter_t c[BUS_SLOTS + 1] = {{0}};
    bus_init(&bus);
    CHECK(!bus_subscribe(&bus, EV_BUTTON, NULL, NULL));
    CHECK(bus_subscribe(&bus, EV_BUTTON, count, &c[0]));
    CHECK(!bus_subscribe(&bus, EV_BUTTON, count, &c[0])); /* дубль */
    for (int i = 1; i < BUS_SLOTS; i++) {
        CHECK(bus_subscribe(&bus, EV_BUTTON, count, &c[i]));
    }
    CHECK(!bus_subscribe(&bus, EV_BUTTON, count, &c[BUS_SLOTS]));
    CHECK_EQ(bus_publish(&bus, EV_BUTTON, 1), BUS_SLOTS);
    CHECK(bus_unsubscribe(&bus, EV_BUTTON, count, &c[1]));
    CHECK(!bus_unsubscribe(&bus, EV_BUTTON, count, &c[1]));
    CHECK(bus_subscribe(&bus, EV_BUTTON, count, &c[BUS_SLOTS]));
}

static void test_order(void)
{
    char a = 'a', b = 'b', c = 'c';
    bus_init(&bus);
    order_len = 0;
    bus_subscribe(&bus, EV_BUTTON, note, &a);
    bus_subscribe(&bus, EV_BUTTON, note, &b);
    bus_subscribe(&bus, EV_BUTTON, note, &c);
    bus_publish(&bus, EV_BUTTON, 0);
    CHECK_EQ(order_len, 3);
    CHECK_MEM(order, "abc", 3);
}

static void test_unsubscribe_inside(void)
{
    counter_t first = {0}, second = {0};
    bus_init(&bus);
    bus_subscribe(&bus, EV_BUTTON, once, &first);
    bus_subscribe(&bus, EV_BUTTON, count, &second);
    CHECK_EQ(bus_publish(&bus, EV_BUTTON, 1), 2); /* второй подписчик не пропущен */
    CHECK_EQ(bus_publish(&bus, EV_BUTTON, 2), 1);
    CHECK_EQ(first.calls, 1);
    CHECK_EQ(second.calls, 2);
}

static int32_t twice(int32_t x) { return x * 2; }
static int32_t negate(int32_t x) { return -x; }

static void test_commands(void)
{
    static const command_t table[] = {{"twice", twice}, {"neg", negate}};
    int32_t r = 0;
    CHECK(command_run(table, 2, "twice", 21, &r));
    CHECK_EQ(r, 42);
    CHECK(command_run(table, 2, "neg", 5, &r));
    CHECK_EQ(r, -5);
    CHECK(!command_run(table, 2, "ne", 5, &r));
    CHECK(!command_run(table, 1, "neg", 5, &r));
    CHECK_EQ(r, -5);
}

int main(void)
{
    check_begin();
    RUN("контекст подписчика", test_context);
    RUN("границы: дубли, NULL, нет мест", test_limits);
    RUN("порядок вызова", test_order);
    RUN("отписка внутри обработчика", test_unsubscribe_inside);
    RUN("таблица команд", test_commands);
    return check_end();
}
