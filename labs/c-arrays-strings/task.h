#ifndef TASK_H
#define TASK_H

#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

/* Скопировать строку в буфер на cap байт (cap >= 1).
 * Результат всегда завершён нулём. true — поместилось целиком, false — обрезано. */
bool str_copy(char *dst, size_t cap, const char *src);

/* {0x0A, 0xFF} -> "0AFF". Вернуть число символов без завершающего нуля.
 * Не помещается вместе с нулём — вернуть 0 и пустую строку. cap >= 1 */
size_t bytes_to_hex(char *dst, size_t cap, const uint8_t *src, size_t len);

/* Разобрать десятичное число 0…65535 ровно из len символов. Нуля в конце НЕТ:
 * это кусок приёмного буфера. Пусто, не цифра, больше 65535 — false, *out не менять. */
bool parse_u16(const char *text, size_t len, uint16_t *out);

/* Разбить команду на слова прямо в буфере: "set  led 1" -> "set", "led", "1".
 * Разделитель — один или несколько пробелов. Вернуть число слов,
 * -1 — если слов больше, чем max. */
int split_command(char *line, char *argv[], int max);

#endif
