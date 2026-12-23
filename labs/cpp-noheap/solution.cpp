#include <cstddef>
#include <new>
#include <utility>

template <typename T, std::size_t N>
class StaticVector {
    static_assert(N > 0, "ёмкость должна быть больше нуля");

public:
    StaticVector() = default;
    StaticVector(const StaticVector &) = delete;
    StaticVector &operator=(const StaticVector &) = delete;

    ~StaticVector() { clear(); }

    // Создать элемент прямо в хранилище. Места нет — вернуть false, ничего не создавая.
    template <typename... Args>
    [[nodiscard]] bool emplace_back(Args &&...args)
    {
        if (full()) {
            return false;
        }
        ::new (static_cast<void *>(storage_ + size_ * sizeof(T))) T(std::forward<Args>(args)...);
        ++size_;
        return true;
    }

    [[nodiscard]] bool push_back(const T &value) { return emplace_back(value); }

    // Удалить последний. Вызывать для пустого — ошибка вызывающего.
    void pop_back()
    {
        --size_;
        slot(size_)->~T();
    }

    void clear()
    {
        while (!empty()) {
            pop_back();
        }
    }

    // Удалить i-й за O(1): на его место переезжает последний, порядок не сохраняется.
    void erase_unordered(std::size_t i)
    {
        if (i != size_ - 1) {
            (*this)[i] = std::move((*this)[size_ - 1]);
        }
        pop_back();
    }

    T       &operator[](std::size_t i) { return *slot(i); }
    const T &operator[](std::size_t i) const { return *slot(i); }

    T       *begin() { return slot(0); }
    T       *end() { return slot(0) + size_; }
    const T *begin() const { return slot(0); }
    const T *end() const { return slot(0) + size_; }

    std::size_t size() const { return size_; }
    bool        empty() const { return size_ == 0; }
    bool        full() const { return size_ == N; }
    static constexpr std::size_t capacity() { return N; }

private:
    T *slot(std::size_t i) { return std::launder(reinterpret_cast<T *>(storage_)) + i; }
    const T *slot(std::size_t i) const
    {
        return std::launder(reinterpret_cast<const T *>(storage_)) + i;
    }

    // Сырые байты: объектов здесь ещё нет, поэтому T() никто не вызывает.
    alignas(T) std::byte storage_[N * sizeof(T)];
    std::size_t size_ = 0;
};
