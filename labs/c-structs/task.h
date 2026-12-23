#ifndef TASK_H
#define TASK_H

#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

/* Кадр датчика, 10 байт:
 *   0     id           u8
 *   1     flags        u8: бит 0 — данные годны, биты 1–3 — заряд батареи 0…7
 *   2–5   uptime_ms    u32, little-endian
 *   6–7   temp_centi   i16, little-endian, сотые доли °C
 *   8–9   pressure     u16, BIG-endian, десятые доли гПа                      */
enum { READING_WIRE_SIZE = 10 };

typedef struct {
    uint32_t uptime_ms;
    int16_t temp_centi;
    uint16_t pressure;
    uint8_t id;
    uint8_t battery;
    bool valid;
} reading_t;

uint16_t get_u16_le(const uint8_t *p);
uint16_t get_u16_be(const uint8_t *p);
uint32_t get_u32_le(const uint8_t *p);

/* Разобрать кадр. len меньше размера кадра — false, *out не менять */
bool reading_decode(const uint8_t *buf, size_t len, reading_t *out);

/* Собрать кадр. Вернуть число байт или 0, если cap мал либо battery > 7 */
size_t reading_encode(const reading_t *in, uint8_t *buf, size_t cap);

#endif
