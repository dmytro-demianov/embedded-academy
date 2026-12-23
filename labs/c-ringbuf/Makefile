include ../common.mk

# Необязательная проверка: гонки между потоками ищет ThreadSanitizer.
.PHONY: tsan
tsan: | build
	$(CC) $(CFLAGS) -fsanitize=thread task.c test.c -o build/tsan
	./build/tsan
