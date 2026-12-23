CXX      := clang++
CXXFLAGS := -std=c++17 -Wall -Wextra -g -fno-exceptions -fno-rtti -fsanitize=address,undefined

.PHONY: task solution clean

task solution:
	@mkdir -p build
	$(CXX) $(CXXFLAGS) -DIMPL='"$@.cpp"' test.cpp -o build/$@
	./build/$@

clean:
	rm -rf build
