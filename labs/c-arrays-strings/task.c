#include "task.h"

bool str_copy(char *dst, size_t cap, const char *src)
{
    return false; /* TODO */
}

size_t bytes_to_hex(char *dst, size_t cap, const uint8_t *src, size_t len)
{
    return 0; /* TODO: сколько байт нужно на len байт данных? */
}

bool parse_u16(const char *text, size_t len, uint16_t *out)
{
    return false; /* TODO: strlen, atoi и strtol здесь не подходят — нет завершающего нуля */
}

int split_command(char *line, char *argv[], int max)
{
    return 0; /* TODO */
}
