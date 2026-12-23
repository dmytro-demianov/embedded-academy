#include <cstdint>
#include <optional>
#include <utility>

#include "fake_hal.hpp"

class ChipSelect {
public:
    explicit ChipSelect(unsigned pin) : pin_(pin) { hal::gpio_write(pin_, false); }
    ~ChipSelect() { hal::gpio_write(pin_, true); }

    ChipSelect(const ChipSelect &) = delete;
    ChipSelect &operator=(const ChipSelect &) = delete;

private:
    unsigned pin_;
};

class IrqLock {
public:
    IrqLock() : saved_(hal::get_primask()) { hal::disable_irq(); }
    ~IrqLock() { hal::set_primask(saved_); }

    IrqLock(const IrqLock &) = delete;
    IrqLock &operator=(const IrqLock &) = delete;

private:
    std::uint32_t saved_;
};

class DmaChannel {
public:
    static std::optional<DmaChannel> acquire()
    {
        const int id = hal::dma_alloc();
        if (id < 0) {
            return std::nullopt;
        }
        return DmaChannel(id);
    }

    ~DmaChannel() { release(); }

    // Объявили перемещение — копирование компилятор сам считает удалённым.
    DmaChannel(DmaChannel &&other) noexcept : id_(std::exchange(other.id_, -1)) {}
    DmaChannel &operator=(DmaChannel &&other) noexcept
    {
        if (this != &other) {
            release();  // сначала вернуть свой канал
            id_ = std::exchange(other.id_, -1);
        }
        return *this;
    }

    int id() const { return id_; }

private:
    explicit DmaChannel(int id) : id_(id) {}
    void release()
    {
        if (id_ >= 0) {
            hal::dma_free(id_);
            id_ = -1;
        }
    }
    int id_;
};

inline std::optional<std::uint8_t> read_reg(unsigned cs_pin, std::uint8_t reg)
{
    ChipSelect cs(cs_pin);
    std::uint8_t rx = 0;
    if (!hal::spi_transfer(static_cast<std::uint8_t>(reg | 0x80), rx)) {
        return std::nullopt;  // CS поднимет деструктор
    }
    if (!hal::spi_transfer(0x00, rx)) {
        return std::nullopt;
    }
    return rx;
}
