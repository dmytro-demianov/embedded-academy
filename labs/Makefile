# make solutions   — собрать и прогнать все решения
# make check-tasks — убедиться, что заготовки собираются и падают на тестах
# make clean       — удалить результаты сборки
LABS := $(sort $(patsubst %/Makefile,%,$(wildcard */Makefile)))

.PHONY: solutions check-tasks clean

solutions:
	@failed=""; for lab in $(LABS); do \
	  if out=$$($(MAKE) --no-print-directory -C $$lab solution 2>&1); then \
	    echo " OK   $$lab: $$(echo "$$out" | tail -1)"; \
	  else \
	    echo "FAIL  $$lab"; echo "$$out"; failed="$$failed $$lab"; \
	  fi; \
	done; \
	if [ -n "$$failed" ]; then echo "Не прошли:$$failed"; exit 1; fi; \
	echo "Все решения проходят тесты"

# Заготовка обязана собраться без предупреждений и провалить тесты.
check-tasks:
	@failed=""; for lab in $(LABS); do \
	  out=$$($(MAKE) --no-print-directory -C $$lab 2>&1); code=$$?; \
	  if [ $$code -eq 0 ]; then echo "FAIL  $$lab: заготовка проходит тесты"; failed=1; \
	  elif echo "$$out" | grep -qE "(warning|error):"; then echo "FAIL  $$lab: заготовка не собирается чисто"; echo "$$out"; failed=1; \
	  else echo " OK   $$lab: собирается, тесты не пройдены"; fi; \
	done; [ -z "$$failed" ]

clean:
	@for lab in $(LABS); do $(MAKE) --no-print-directory -C $$lab clean; done
