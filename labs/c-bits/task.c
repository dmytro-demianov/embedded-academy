#include "task.h"

uint32_t bit_set(uint32_t reg, unsigned n)
{
    return 0; /* TODO */
}

uint32_t bit_clear(uint32_t reg, unsigned n)
{
    return 0; /* TODO */
}

uint32_t bit_toggle(uint32_t reg, unsigned n)
{
    return 0; /* TODO */
}

bool bit_test(uint32_t reg, unsigned n)
{
    return false; /* TODO */
}

uint32_t field_mask(unsigned pos, unsigned width)
{
    return 0; /* TODO: что будет с 1u << 32? */
}

uint32_t field_get(uint32_t reg, unsigned pos, unsigned width)
{
    return 0; /* TODO */
}

uint32_t field_set(uint32_t reg, unsigned pos, unsigned width, uint32_t value)
{
    return 0; /* TODO: очистить поле, затем вписать значение */
}

void gpio_make_output(volatile uint32_t *moder, unsigned pin)
{
    /* TODO: прочитать регистр, изменить копию, записать один раз */
}

uint32_t bsrr_value(uint16_t set_pins, uint16_t reset_pins)
{
    return 0; /* TODO: во что превращается uint16_t перед сдвигом? */
}
