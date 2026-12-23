#include "../check.h"
#include "task.h"

#define Q16(x) ((q16_t)((x) * 65536.0)) /* только для тестов: на компьютере double не жалко */

static void test_convert(void)
{
    CHECK_EQ(q16_from_int(1), 65536);
    CHECK_EQ(q16_from_int(-32768), INT32_MIN);
    CHECK_EQ(q16_from_int(32767), 0x7FFF0000);
    CHECK_EQ(q16_to_int(Q16(2.25)), 2);
    CHECK_EQ(q16_to_int(Q16(2.5)), 3);
    CHECK_EQ(q16_to_int(Q16(-2.5)), -3);
    CHECK_EQ(q16_to_int(Q16(-2.25)), -2);
    CHECK_EQ(q16_to_int(INT32_MAX), 32768);
}

static void test_mul(void)
{
    CHECK_EQ(q16_mul(Q16(1.5), Q16(2.0)), Q16(3.0));
    CHECK_EQ(q16_mul(Q16(-1.5), Q16(2.5)), Q16(-3.75));
    CHECK_EQ(q16_mul(Q16(200.0), Q16(100.0)), Q16(20000.0)); /* в int32_t такое произведение не влезло бы */
    CHECK_EQ(q16_mul(1, Q16(0.5)), 1);                       /* половина младшего разряда — вверх */
    CHECK_EQ(q16_mul(-1, Q16(0.5)), -1);
    CHECK_EQ(q16_mul(Q16(300.0), Q16(300.0)), INT32_MAX);
    CHECK_EQ(q16_mul(Q16(-300.0), Q16(300.0)), INT32_MIN);
}

static void test_div(void)
{
    CHECK_EQ(q16_div(Q16(3.0), Q16(2.0)), Q16(1.5));
    CHECK_EQ(q16_div(Q16(-1.0), Q16(3.0)), -21845);
    CHECK_EQ(q16_div(Q16(1.0), 1), INT32_MAX);
    CHECK_EQ(q16_div(INT32_MIN, -1), INT32_MAX);
    CHECK_EQ(q16_div(5, 0), INT32_MAX);
    CHECK_EQ(q16_div(-5, 0), INT32_MIN);
    CHECK_EQ(q16_div(0, 0), 0);
}

static void test_q15(void)
{
    CHECK_EQ(q15_add(16384, 8192), 24576);
    CHECK_EQ(q15_add(30000, 10000), 32767);
    CHECK_EQ(q15_add(-30000, -10000), -32768);
    CHECK_EQ(q15_mul(16384, 16384), 8192); /* 0.5 * 0.5 */
    CHECK_EQ(q15_mul(-32768, 16384), -16384);
    CHECK_EQ(q15_mul(-32768, -32768), 32767); /* +1.0 в Q15 не существует */
}

static void test_adc(void)
{
    CHECK_EQ(adc_to_mv(0, 3300), 0);
    CHECK_EQ(adc_to_mv(4095, 3300), 3300);
    CHECK_EQ(adc_to_mv(2048, 3300), 1650);
    CHECK_EQ(adc_to_mv(1, 3300), 1); /* 0,806 мВ */
    CHECK_EQ(adc_to_mv(4095, 5000), 5000);
}

int main(void)
{
    check_begin();
    RUN("перевод в Q16.16 и обратно", test_convert);
    RUN("умножение Q16.16", test_mul);
    RUN("деление Q16.16", test_div);
    RUN("Q15 с насыщением", test_q15);
    RUN("код ADC в милливольты", test_adc);
    return check_end();
}
