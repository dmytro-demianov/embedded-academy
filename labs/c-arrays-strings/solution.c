#include "task.h"

bool str_copy(char *dst, size_t cap, const char *src)
{
    size_t i = 0;
    while (i < cap - 1 && src[i] != '\0') {
        dst[i] = src[i];
        i++;
    }
    dst[i] = '\0';
    return src[i] == '\0';
}

size_t bytes_to_hex(char *dst, size_t cap, const uint8_t *src, size_t len)
{
    static const char digits[] = "0123456789ABCDEF";

    dst[0] = '\0';
    if (len > (cap - 1) / 2) { /* деление вместо len * 2 + 1: так ничего не переполнится */
        return 0;
    }
    for (size_t i = 0; i < len; i++) {
        dst[2 * i] = digits[src[i] >> 4];
        dst[2 * i + 1] = digits[src[i] & 0x0F];
    }
    dst[2 * len] = '\0';
    return 2 * len;
}

bool parse_u16(const char *text, size_t len, uint16_t *out)
{
    if (len == 0) {
        return false;
    }
    uint32_t value = 0;
    for (size_t i = 0; i < len; i++) {
        if (text[i] < '0' || text[i] > '9') {
            return false;
        }
        value = value * 10 + (uint32_t)(text[i] - '0');
        if (value > UINT16_MAX) { /* проверка на каждом шаге: длинная строка не переполнит value */
            return false;
        }
    }
    *out = (uint16_t)value;
    return true;
}

int split_command(char *line, char *argv[], int max)
{
    int count = 0;
    for (;;) {
        while (*line == ' ') {
            *line++ = '\0';
        }
        if (*line == '\0') {
            return count;
        }
        if (count == max) {
            return -1;
        }
        argv[count++] = line;
        while (*line != ' ' && *line != '\0') {
            line++;
        }
    }
}
