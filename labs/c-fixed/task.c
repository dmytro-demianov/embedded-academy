#include "task.h"

q16_t q16_from_int(int32_t value)
{
    return 0; /* TODO: сдвиг отрицательного числа влево — UB, умножение — нет */
}

int32_t q16_to_int(q16_t value)
{
    return 0; /* TODO */
}

q16_t q16_mul(q16_t a, q16_t b)
{
    return 0; /* TODO: промежуточный результат — int64_t */
}

q16_t q16_div(q16_t a, q16_t b)
{
    return 0; /* TODO */
}

q15_t q15_add(q15_t a, q15_t b)
{
    return 0; /* TODO */
}

q15_t q15_mul(q15_t a, q15_t b)
{
    return 0; /* TODO: сколько будет -1.0 * -1.0? */
}

uint32_t adc_to_mv(uint16_t raw, uint32_t vref_mv)
{
    return 0; /* TODO */
}
