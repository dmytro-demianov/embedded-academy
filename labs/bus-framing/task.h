#ifndef TASK_H
#define TASK_H

#include <stddef.h>
#include <stdint.h>

/* Кадр:
 *   0xA5 | VERSION | TYPE | LEN | PAYLOAD (LEN байт, 0…64) | CRC_LO | CRC_HI
 * CRC считается по VERSION, TYPE, LEN и PAYLOAD.
 * Алгоритм — CRC-16/IBM-3740 (часто зовут CCITT-FALSE): poly 0x1021, init 0xFFFF,
 * старший бит первым, без отражения и финального XOR. crc("123456789") = 0x29B1 */
enum {
    FRAME_SOF = 0xA5,
    FRAME_VERSION = 1,
    FRAME_MAX_PAYLOAD = 64,
    FRAME_OVERHEAD = 6, /* SOF, версия, тип, длина, два байта CRC */
};

/* Посчитать CRC по куску данных. Первый вызов — с crc = 0xFFFF,
 * следующий кусок — с результатом предыдущего */
uint16_t crc16(uint16_t crc, const uint8_t *data, size_t len);

/* Собрать кадр. Вернуть его длину; 0 — payload длиннее 64 байт или не хватает cap */
size_t frame_encode(uint8_t type, const uint8_t *payload, size_t len, uint8_t *out, size_t cap);

typedef enum { PS_SOF, PS_VERSION, PS_TYPE, PS_LEN, PS_PAYLOAD, PS_CRC_LO, PS_CRC_HI } parser_state_t;

typedef enum {
    FRAME_NONE,        /* кадр ещё не закончен */
    FRAME_READY,       /* type, len и payload годны до следующего вызова */
    FRAME_BAD_VERSION,
    FRAME_BAD_LEN,
    FRAME_BAD_CRC,
} frame_result_t;

typedef struct {
    parser_state_t state;
    uint8_t type;
    uint8_t len;
    uint8_t pos;
    uint16_t crc;    /* посчитанная на лету */
    uint16_t rx_crc; /* принятая */
    uint8_t payload[FRAME_MAX_PAYLOAD];
} parser_t;

/* Начать поиск кадра заново. Вызывают при старте и после паузы в линии */
void parser_reset(parser_t *p);

/* Обработать один байт. После любой ошибки автомат снова ищет SOF.
 * На месте версии пришёл ещё один 0xA5 — считать его новым началом кадра */
frame_result_t parser_feed(parser_t *p, uint8_t byte);

#endif
