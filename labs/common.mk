# Общие правила лабораторных на C. Подключается из labs/<id>/Makefile.
CC      := clang
CFLAGS  := -std=c11 -g -O1 -Wall -Wextra -I..
SAN     := -fsanitize=address,undefined -fno-sanitize-recover=undefined -fno-omit-frame-pointer
LDLIBS  := -lm
DEPS    := test.c task.h ../check.h ../common.mk Makefile

.PHONY: all solution clean

all: build/task
	./build/task

solution: build/solution
	./build/solution

# В заготовке параметры ещё не используются, поэтому это предупреждение выключено.
build/task: task.c $(DEPS) | build
	$(CC) $(CFLAGS) -Wno-unused-parameter $(SAN) task.c test.c -o $@ $(LDLIBS)

build/solution: solution.c $(DEPS) | build
	$(CC) $(CFLAGS) -Werror $(SAN) solution.c test.c -o $@ $(LDLIBS)

build:
	mkdir -p build

clean:
	rm -rf build
