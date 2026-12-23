#include "../check.h"
#include "task.h"

static void test_single_bits(void)
{
    CHECK_EQ(bit_set(0x00000001u, 5), 0x00000021u);
    CHECK_EQ(bit_set(0x00000020u, 5), 0x00000020u);
    CHECK_EQ(bit_set(0, 31), 0x80000000u);
    CHECK_EQ(bit_clear(0xFFFFFFFFu, 0), 0xFFFFFFFEu);
    CHECK_EQ(bit_clear(0xFFFFFFFFu, 31), 0x7FFFFFFFu);
    CHECK_EQ(bit_clear(0x00000010u, 5), 0x00000010u);
    CHECK_EQ(bit_toggle(0x00000020u, 5), 0);
    CHECK_EQ(bit_toggle(0, 5), 0x00000020u);
}

static void test_bit_test(void)
{
    CHECK(bit_test(0x80000000u, 31));
    CHECK(bit_test(0x00000100u, 8)); /* результат не должен обрезаться до младшего байта */
    CHECK(!bit_test(0x7FFFFFFFu, 31));
}

static void test_mask(void)
{
    CHECK_EQ(field_mask(0, 1), 0x1u);
    CHECK_EQ(field_mask(4, 3), 0x70u);
    CHECK_EQ(field_mask(24, 8), 0xFF000000u);
    CHECK_EQ(field_mask(0, 32), 0xFFFFFFFFu);
}

static void test_fields(void)
{
    CHECK_EQ(field_get(0xABCD1234u, 8, 4), 0x2u);
    CHECK_EQ(field_get(0xABCD1234u, 28, 4), 0xAu);
    CHECK_EQ(field_get(0xABCD1234u, 0, 32), 0xABCD1234u);
    CHECK_EQ(field_set(0xFFFFFFFFu, 8, 4, 0x5u), 0xFFFFF5FFu);
    CHECK_EQ(field_set(0, 28, 4, 0xAu), 0xA0000000u);
    CHECK_EQ(field_set(0x12345678u, 0, 32, 0xCAFEBABEu), 0xCAFEBABEu);
    CHECK_EQ(field_set(0, 4, 2, 0xFFu), 0x30u); /* лишние биты не портят соседей */
}

static void test_gpio(void)
{
    volatile uint32_t moder = 0xFFFFFFFFu;
    gpio_make_output(&moder, 5);
    CHECK_EQ(moder, 0xFFFFF7FFu);
    gpio_make_output(&moder, 15);
    CHECK_EQ(moder, 0x7FFFF7FFu);
    moder = 0xA8000000u;
    gpio_make_output(&moder, 5);
    CHECK_EQ(moder, 0xA8000400u);
}

static void test_bsrr(void)
{
    CHECK_EQ(bsrr_value(1u << 5, 0), 0x00000020u);
    CHECK_EQ(bsrr_value(0, 1u << 5), 0x00200000u);
    CHECK_EQ(bsrr_value(0x0001u, 0x8000u), 0x80000001u);
}

int main(void)
{
    check_begin();
    RUN("установка, сброс и переключение бита", test_single_bits);
    RUN("проверка бита", test_bit_test);
    RUN("маска поля, включая ширину 32", test_mask);
    RUN("чтение и запись поля", test_fields);
    RUN("режим ножки в MODER", test_gpio);
    RUN("слово для BSRR", test_bsrr);
    return check_end();
}
