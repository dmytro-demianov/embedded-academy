#include "../check.h"
#include "task.h"

#include <stdlib.h>

/* Копия ровно в n байт в куче: чтение или запись на байт дальше ловит AddressSanitizer */
static void *exact(const void *data, size_t n)
{
    void *p = malloc(n);
    if (p == NULL) {
        abort();
    }
    memcpy(p, data, n);
    return p;
}

static void check_copy(const char *src, size_t cap, const char *want, bool fits)
{
    char *dst = malloc(cap);
    if (dst == NULL) {
        abort();
    }
    memset(dst, '#', cap);
    CHECK(str_copy(dst, cap, src) == fits);
    CHECK_MEM(dst, want, strlen(want) + 1);
    free(dst);
}

static void test_copy(void)
{
    check_copy("led", 8, "led", true);
    check_copy("led", 4, "led", true);
    check_copy("led", 3, "le", false);
    check_copy("led", 1, "", false);
    check_copy("", 1, "", true);
}

static void test_hex(void)
{
    const uint8_t data[] = {0x00, 0x0A, 0xFF, 0x9C};
    char *dst = exact("#########", 9);
    CHECK_EQ(bytes_to_hex(dst, 9, data, 4), 8);
    CHECK_MEM(dst, "000AFF9C", 9);
    dst[0] = '#';
    CHECK_EQ(bytes_to_hex(dst, 8, data, 4), 0); /* нет места под завершающий ноль */
    CHECK_EQ(dst[0], '\0');
    CHECK_EQ(bytes_to_hex(dst, 1, data, 0), 0);
    CHECK_EQ(dst[0], '\0');
    free(dst);
}

static void check_parse(const char *text, bool ok, uint16_t want)
{
    size_t len = strlen(text);
    char *raw = exact(text, len != 0 ? len : 1); /* без завершающего нуля */
    uint16_t out = 777;
    CHECK(parse_u16(raw, len, &out) == ok);
    CHECK_EQ(out, ok ? want : 777);
    free(raw);
}

static void test_parse(void)
{
    check_parse("0", true, 0);
    check_parse("0042", true, 42);
    check_parse("65535", true, 65535);
    check_parse("65536", false, 0);
    check_parse("99999999999999999999", false, 0);
    check_parse("", false, 0);
    check_parse("-1", false, 0);
    check_parse("12a", false, 0);
    check_parse(" 12", false, 0);
}

static void test_split(void)
{
    char *line = exact("  set  led 1 ", sizeof "  set  led 1 ");
    char *argv[3] = {NULL, NULL, NULL};
    if (CHECK_EQ(split_command(line, argv, 3), 3)) {
        CHECK(strcmp(argv[0], "set") == 0);
        CHECK(strcmp(argv[1], "led") == 0);
        CHECK(strcmp(argv[2], "1") == 0);
        CHECK(argv[0] == line + 2); /* слова лежат в исходном буфере, копий нет */
    }
    free(line);

    char many[] = "a b c d";
    CHECK_EQ(split_command(many, argv, 3), -1);
    char spaces[] = "   ";
    CHECK_EQ(split_command(spaces, argv, 3), 0);
    char empty[] = "";
    CHECK_EQ(split_command(empty, argv, 3), 0);
}

int main(void)
{
    check_begin();
    RUN("копирование строки с границей", test_copy);
    RUN("байты в HEX", test_hex);
    RUN("число из буфера без нуля в конце", test_parse);
    RUN("разбор команды на слова", test_split);
    return check_end();
}
