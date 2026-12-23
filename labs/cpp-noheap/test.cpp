#include <cstdint>
#include <cstdio>
#include <cstdlib>

#include IMPL

// Любое обращение к куче во время проверок считаем.
static int heap_calls;
void *operator new(std::size_t n) { ++heap_calls; return std::malloc(n); }
void  operator delete(void *p) noexcept { std::free(p); }
void  operator delete(void *p, std::size_t) noexcept { std::free(p); }

static int failed;
#define CHECK(cond)                                                    \
    do {                                                               \
        if (!(cond)) {                                                 \
            ++failed;                                                  \
            std::printf("  НЕ ТАК (строка %d): %s\n", __LINE__, #cond); \
        }                                                              \
    } while (0)

// Тип без конструктора по умолчанию, считает живые объекты.
struct Event {
    static inline int alive;
    static inline int bad_destroy;
    int  id;
    bool live = true;
    explicit Event(int i) : id(i) { ++alive; }
    Event(const Event &o) : id(o.id) { ++alive; }
    Event &operator=(const Event &) = default;
    ~Event()
    {
        if (!live) { ++bad_destroy; }
        live = false;
        --alive;
    }
};

struct alignas(16) Block { std::uint8_t data[16]; };

static void test_basic()
{
    std::puts("1. Добавить, переполнить, обойти");
    StaticVector<int, 4> v;
    CHECK(v.empty());
    for (int i = 0; i < 4; ++i) { CHECK(v.push_back(i * 10)); }
    CHECK(v.full());
    CHECK(!v.push_back(99));
    CHECK(v.size() == 4);
    int sum = 0;
    for (int x : v) { sum += x; }
    CHECK(sum == 60);
}

static void test_lifetime()
{
    std::puts("2. Время жизни элементов");
    {
        StaticVector<Event, 3> v;
        CHECK(Event::alive == 0);           // пустой вектор никого не создал
        CHECK(v.emplace_back(1));
        CHECK(v.emplace_back(2));
        CHECK(v.emplace_back(3));
        CHECK(!v.emplace_back(4));
        CHECK(Event::alive == 3);
        if (v.size() == 3) {
            v.pop_back();
            CHECK(Event::alive == 2);
        }
        v.clear();
        CHECK(Event::alive == 0);
        CHECK(v.emplace_back(5));
        CHECK(Event::alive == 1);
    }
    CHECK(Event::alive == 0);               // деструктор вектора прибрал
    CHECK(Event::bad_destroy == 0);
}

static void test_erase()
{
    std::puts("3. erase_unordered");
    StaticVector<Event, 4> v;
    for (int i = 1; i <= 4; ++i) { (void)v.emplace_back(i); }
    CHECK(v.size() == 4);
    if (v.size() == 4) {
        v.erase_unordered(1);               // 1 4 3
        CHECK(v.size() == 3 && v[0].id == 1 && v[1].id == 4 && v[2].id == 3);
        v.erase_unordered(2);               // последний: переезжать некому
        CHECK(v.size() == 2 && v[1].id == 4);
        CHECK(Event::alive == 2);
    }
}

static void test_layout()
{
    std::puts("4. Выравнивание и куча");
    StaticVector<Block, 2> v;
    (void)v.emplace_back();
    CHECK(reinterpret_cast<std::uintptr_t>(v.begin()) % 16 == 0);
    CHECK(sizeof(StaticVector<std::uint32_t, 8>) <= 8 * 4 + sizeof(std::size_t) + 4);
    CHECK(heap_calls == 0);
}

int main()
{
    test_basic();
    test_lifetime();
    test_erase();
    test_layout();
    if (failed) {
        std::printf("Не прошло проверок: %d\n", failed);
        return 1;
    }
    std::puts("Всё верно.");
    return 0;
}
