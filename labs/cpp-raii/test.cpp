#include <cstdio>
#include <type_traits>
#include <utility>

#include IMPL

static int failed;
#define CHECK(cond)                                                    \
    do {                                                               \
        if (!(cond)) {                                                 \
            ++failed;                                                  \
            std::printf("  НЕ ТАК (строка %d): %s\n", __LINE__, #cond); \
        }                                                              \
    } while (0)

static void test_chip_select()
{
    std::puts("1. ChipSelect");
    hal::pins[4] = true;
    {
        ChipSelect cs(4);
        CHECK(hal::pins[4] == false);
    }
    CHECK(hal::pins[4] == true);
    CHECK(hal::pin_writes == 2);
    CHECK(!std::is_copy_constructible_v<ChipSelect>);
    CHECK(!std::is_copy_assignable_v<ChipSelect>);
}

static void test_irq_lock()
{
    std::puts("2. IrqLock");
    hal::primask = 0;
    {
        IrqLock outer;
        CHECK(hal::primask == 1);
        {
            IrqLock inner;
            CHECK(hal::primask == 1);
        }
        CHECK(hal::primask == 1);  // внутренний блок не включил прерывания
    }
    CHECK(hal::primask == 0);
    CHECK(!std::is_copy_constructible_v<IrqLock>);
}

static int busy_channels()
{
    int n = 0;
    for (bool b : hal::dma_busy) { n += b; }
    return n;
}

static void test_dma()
{
    std::puts("3. DmaChannel");
    CHECK(!std::is_copy_constructible_v<DmaChannel>);
    CHECK(std::is_nothrow_move_constructible_v<DmaChannel>);
    {
        auto a = DmaChannel::acquire();
        auto b = DmaChannel::acquire();
        CHECK(a.has_value() && b.has_value());
        if (a && b) {
            CHECK(busy_channels() == 2);
            DmaChannel moved = std::move(*a);
            CHECK(moved.id() == 0);
            CHECK(a->id() == -1);
            CHECK(busy_channels() == 2);
            moved = std::move(*b);     // канал 0 вернулся, канал 1 переехал
            CHECK(moved.id() == 1);
            CHECK(busy_channels() == 1);
        }
    }
    CHECK(busy_channels() == 0);
    CHECK(hal::dma_double_free == 0);
    {
        std::optional<DmaChannel> all[4];
        for (auto &ch : all) { ch = DmaChannel::acquire(); }
        CHECK(busy_channels() == 4);
        CHECK(!DmaChannel::acquire().has_value());
    }
    CHECK(busy_channels() == 0);
    CHECK(hal::dma_double_free == 0);
}

static void test_read_reg()
{
    std::puts("4. read_reg");
    hal::cs_watch = 7;
    hal::pins[7] = true;
    hal::spi_ok = true;
    hal::spi_reply = 0x68;
    const auto v = read_reg(7, 0x75);
    CHECK(v.has_value() && *v == 0x68);
    CHECK(hal::cs_low_during_transfer);
    CHECK(hal::pins[7] == true);

    hal::spi_ok = false;
    CHECK(!read_reg(7, 0x75).has_value());
    CHECK(hal::cs_low_during_transfer);
    CHECK(hal::pins[7] == true);  // ошибка обмена, а CS всё равно поднят
}

int main()
{
    test_chip_select();
    test_irq_lock();
    test_dma();
    test_read_reg();
    if (failed) {
        std::printf("Не прошло проверок: %d\n", failed);
        return 1;
    }
    std::puts("Всё верно.");
    return 0;
}
