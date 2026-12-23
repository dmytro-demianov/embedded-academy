// Поддельное железо для проверки на компьютере. Менять не нужно.
#pragma once
#include <cstdint>

namespace hal {

// --- GPIO: 16 ног, true = высокий уровень ---
inline bool pins[16];
inline int  pin_writes;
inline void gpio_write(unsigned pin, bool level) { pins[pin] = level; ++pin_writes; }

// --- Прерывания: как __get_PRIMASK / __disable_irq / __set_PRIMASK ---
inline std::uint32_t primask;                       // 0 = разрешены, 1 = запрещены
inline std::uint32_t get_primask() { return primask; }
inline void          disable_irq() { primask = 1; }
inline void          set_primask(std::uint32_t v) { primask = v; }

// --- DMA: 4 канала, занять и вернуть ---
inline bool dma_busy[4];
inline int  dma_double_free;
inline int  dma_alloc()                              // номер канала или -1
{
    for (int i = 0; i < 4; ++i) {
        if (!dma_busy[i]) { dma_busy[i] = true; return i; }
    }
    return -1;
}
inline void dma_free(int ch)
{
    if (!dma_busy[ch]) { ++dma_double_free; }
    dma_busy[ch] = false;
}

// --- SPI: ответ задаёт тест, false = ошибка обмена ---
inline bool         spi_ok = true;
inline std::uint8_t spi_reply;
inline bool         cs_low_during_transfer;
inline unsigned     cs_watch;
inline bool spi_transfer(std::uint8_t /*tx*/, std::uint8_t &rx)
{
    cs_low_during_transfer = !pins[cs_watch];
    rx = spi_reply;
    return spi_ok;
}

}  // namespace hal
