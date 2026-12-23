#include "task.h"

/* Деление с округлением до ближайшего, половина — от нуля. den > 0 */
static int64_t div_round(int64_t num, int64_t den)
{
    return (num >= 0 ? num + den / 2 : num - den / 2) / den;
}

static int64_t clamp(int64_t v, int64_t lo, int64_t hi)
{
    return v < lo ? lo : v > hi ? hi : v;
}

q16_t q16_from_int(int32_t value)
{
    return value * Q16_ONE;
}

int32_t q16_to_int(q16_t value)
{
    return (int32_t)div_round(value, Q16_ONE);
}

q16_t q16_mul(q16_t a, q16_t b)
{
    return (q16_t)clamp(div_round((int64_t)a * b, Q16_ONE), INT32_MIN, INT32_MAX);
}

q16_t q16_div(q16_t a, q16_t b)
{
    if (b == 0) {
        return a > 0 ? INT32_MAX : a < 0 ? INT32_MIN : 0;
    }
    return (q16_t)clamp((int64_t)a * Q16_ONE / b, INT32_MIN, INT32_MAX);
}

q15_t q15_add(q15_t a, q15_t b)
{
    return (q15_t)clamp((int32_t)a + b, INT16_MIN, INT16_MAX);
}

q15_t q15_mul(q15_t a, q15_t b)
{
    return (q15_t)clamp(div_round((int32_t)a * b, 32768), INT16_MIN, INT16_MAX);
}

uint32_t adc_to_mv(uint16_t raw, uint32_t vref_mv)
{
    return (raw * vref_mv + 4095u / 2u) / 4095u;
}
