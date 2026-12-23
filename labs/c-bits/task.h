#ifndef TASK_H
#define TASK_H

#include <stdbool.h>
#include <stdint.h>

/* n — номер бита, 0…31 */
uint32_t bit_set(uint32_t reg, unsigned n);
uint32_t bit_clear(uint32_t reg, unsigned n);
uint32_t bit_toggle(uint32_t reg, unsigned n);
bool bit_test(uint32_t reg, unsigned n);

/* Маска поля: width единиц, начиная с бита pos. width 1…32, pos + width <= 32 */
uint32_t field_mask(unsigned pos, unsigned width);
/* Значение поля, сдвинутое к биту 0 */
uint32_t field_get(uint32_t reg, unsigned pos, unsigned width);
/* reg с новым значением поля. Лишние старшие биты value отбросить, соседей не трогать */
uint32_t field_set(uint32_t reg, unsigned pos, unsigned width, uint32_t value);

/* Перевести ножку pin (0…15) в режим выхода: её двухбитное поле в MODER = 01 */
void gpio_make_output(volatile uint32_t *moder, unsigned pin);
/* Значение для BSRR: биты 0–15 ставят ножки в 1, биты 16–31 сбрасывают в 0 */
uint32_t bsrr_value(uint16_t set_pins, uint16_t reset_pins);

#endif
