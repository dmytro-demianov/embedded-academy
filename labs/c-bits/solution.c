#include "task.h"

uint32_t bit_set(uint32_t reg, unsigned n)
{
    return reg | (UINT32_C(1) << n);
}

uint32_t bit_clear(uint32_t reg, unsigned n)
{
    return reg & ~(UINT32_C(1) << n);
}

uint32_t bit_toggle(uint32_t reg, unsigned n)
{
    return reg ^ (UINT32_C(1) << n);
}

bool bit_test(uint32_t reg, unsigned n)
{
    return ((reg >> n) & 1u) != 0;
}

uint32_t field_mask(unsigned pos, unsigned width)
{
    /* Сдвиг вправо на 32 - width: при width 1…32 он всегда меньше 32 */
    return (UINT32_MAX >> (32u - width)) << pos;
}

uint32_t field_get(uint32_t reg, unsigned pos, unsigned width)
{
    return (reg & field_mask(pos, width)) >> pos;
}

uint32_t field_set(uint32_t reg, unsigned pos, unsigned width, uint32_t value)
{
    uint32_t mask = field_mask(pos, width);
    return (reg & ~mask) | ((value << pos) & mask);
}

void gpio_make_output(volatile uint32_t *moder, unsigned pin)
{
    *moder = field_set(*moder, pin * 2u, 2u, 1u);
}

uint32_t bsrr_value(uint16_t set_pins, uint16_t reset_pins)
{
    /* Без приведения reset_pins стал бы int, и сдвиг бита 15 вышел бы за его диапазон */
    return ((uint32_t)reset_pins << 16) | set_pins;
}
