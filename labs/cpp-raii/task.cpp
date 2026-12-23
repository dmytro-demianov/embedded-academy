// Задание: четыре небольших куска RAII. Ищите TODO. Проверка: make
#include <cstdint>
#include <optional>
#include <utility>

#include "fake_hal.hpp"

// 1. Выбор микросхемы на SPI: конструктор опускает ногу CS, деструктор поднимает.
class ChipSelect {
public:
    explicit ChipSelect(unsigned pin) : pin_(pin)
    {
        // TODO: опустить CS
    }
    // TODO: деструктор и запрет копирования

private:
    [[maybe_unused]] unsigned pin_;
};

// 2. Запрет прерываний на время блока. Должен работать и вложенным:
//    внутренний блок не имеет права включить прерывания раньше внешнего.
class IrqLock {
public:
    IrqLock()
    {
        // TODO: запомнить прежнее состояние и запретить прерывания
    }
    // TODO: деструктор возвращает прежнее состояние, копирование запрещено
};

// 3. Владелец канала DMA: копировать нельзя, передать можно.
class DmaChannel {
public:
    // Свободных каналов нет — вернуть std::nullopt.
    static std::optional<DmaChannel> acquire()
    {
        return std::nullopt;  // TODO
    }

    // TODO: деструктор, перемещающий конструктор, перемещающее присваивание

    int id() const { return id_; }

private:
    explicit DmaChannel(int id) : id_(id) {}
    int id_;  // -1 — владеть нечем
};

// 4. Прочитать регистр: два обмена (адрес, данные) под одним ChipSelect.
//    Любой обмен вернул false — вернуть std::nullopt. CS поднимается сам.
inline std::optional<std::uint8_t> read_reg(unsigned cs_pin, std::uint8_t reg)
{
    (void)cs_pin;
    (void)reg;
    return std::nullopt;  // TODO
}
