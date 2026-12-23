#!/usr/bin/env python3
"""Доля вакансий, в которых встречается каждое требование. Пишет research/market.json.

python3 research/analyze.py            # читает research/dou-vacancies.json
"""
import json, re
from collections import Counter
from pathlib import Path

HERE = Path(__file__).parent

# id: (название, регулярка). id используется в `skills:` уроков.
SKILLS = {
    "Языки": {
        "c": ("C", r"(?<![\w+#./-])[CС](?![\w+#'’]|\s?\+\+|\s?#|[-/ ]?level|\.?V\b)(?!\s*&\s*[A-Z]\w)|embedded c\b|мов\w* [cс]і\b"),
        "cpp": ("C++", r"[cс]\s?\+\+|\bcpp\b|[cс]/[cс]\+\+"),
        "python": ("Python", r"\bpython\b"),
        "rust": ("Rust", r"\brust\b"),
        "asm": ("Assembler", r"assembl(er|y)\b(?! line)|асемблер|ассемблер"),
        "bash": ("Bash / shell", r"\bbash\b|\bshell\b"),
        "hdl": ("Verilog / VHDL (FPGA)", r"verilog|\bvhdl\b|\bfpga\b|\bпліс\b"),
        "matlab": ("MATLAB / Simulink", r"matlab|simulink"),
    },
    "Микроконтроллеры и процессоры": {
        "stm32": ("STM32", r"stm\s?-?32|\bstm\b"),
        "esp32": ("ESP32 / ESP8266", r"\besp[- ]?(32|8266|idf)|espressif"),
        "nrf": ("Nordic nRF", r"\bnrf\d*|nordic"),
        "avr": ("AVR / Arduino", r"\bavr\b|atmega|arduino"),
        "cortexm": ("ARM Cortex-M", r"cortex|\barm\b"),
        "pic": ("PIC / Microchip", r"\bpic\d*\b|microchip"),
        "nxp": ("NXP / i.MX / S32", r"\bnxp\b|\bi\.?mx\b|\bs32"),
        "ti": ("TI (MSP430, C2000, Tiva)", r"\bmsp430|\bc2000|texas instruments|\btms320"),
        "riscv": ("RISC-V", r"risc-?v"),
        "sbc": ("Raspberry Pi / одноплатники", r"raspberry|rpi\b|orange pi|single[- ]board|rockchip"),
        "jetson": ("NVIDIA Jetson", r"jetson"),
        "soc": ("SoC / SoM (Qualcomm, Zynq…)", r"\bsoc\b|\bsom\b|zynq|qualcomm|snapdragon"),
    },
    "Интерфейсы и периферия": {
        "uart": ("UART / RS-485", r"\bu(s)?art\b|rs-?\s?(485|232|422)"),
        "spi": ("SPI", r"\bq?spi\b"),
        "i2c": ("I²C", r"\bi2c\b|\bi²c\b|\biic\b"),
        "can": ("CAN", r"\bCAN\b(?! (you|be|do|work))|can[- ]?(bus|fd|open)|dronecan"),
        "usb": ("USB", r"\busb\b"),
        "adc": ("ADC / DAC", r"\badc\b|\bdac\b|\bацп\b|\bцап\b"),
        "timers": ("Таймеры / PWM", r"\bpwm\b|\bшім\b|\btimers?\b|таймер"),
        "dma": ("DMA", r"\bdma\b"),
        "irq": ("Прерывания", r"interrupt|перериван|\bnvic\b|\bisr\b"),
        "ethernet": ("Ethernet", r"ethernet"),
        "modbus": ("Modbus", r"modbus"),
        "mipi": ("MIPI CSI / DSI", r"\bmipi\b|\bcsi\b|\bdsi\b"),
    },
    "Связь и сети": {
        "ble": ("Bluetooth / BLE", r"bluetooth|\bble\b"),
        "wifi": ("Wi-Fi", r"wi-?fi"),
        "lora": ("LoRa / LoRaWAN / ELRS", r"\blora|\belrs\b|expresslrs"),
        "cellular": ("GSM / LTE / NB-IoT", r"\bgsm\b|\blte\b|nb-?iot|\b[45]g\b|cellular"),
        "rf": ("Радио (RF, SDR)", r"\brf\b|\bsdr\b|радіо|radio"),
        "tcpip": ("TCP/IP, UDP, сокеты", r"tcp|\budp\b|\bsocket|lwip|мережев\w+ протокол|network(ing)? protocol"),
        "mqtt": ("MQTT / HTTP / IoT-облако", r"mqtt|\bcoap\b|\biot\b"),
        "gnss": ("GPS / GNSS", r"\bgps\b|\bgnss\b|\brtk\b"),
        "zigbee": ("Zigbee / Thread / Matter", r"zigbee|\bthread\b(?=.{0,20}(matter|zigbee))|\bmatter\b(?=.{0,20}(thread|zigbee|protocol))"),
        "mavlink": ("MAVLink", r"mavlink"),
    },
    "Операционные системы": {
        "freertos": ("FreeRTOS", r"free\s?rtos"),
        "rtos": ("RTOS (любая)", r"\brtos|free\s?rtos|zephyr|threadx|chibios|nuttx|vxworks|\bqnx\b|операційн\w+ систем\w+ реального часу"),
        "zephyr": ("Zephyr", r"zephyr"),
        "baremetal": ("Bare-metal", r"bare[- ]?metal"),
        "linux": ("Linux", r"linux"),
        "emblinux": ("Embedded Linux: Yocto / Buildroot", r"embedded linux|yocto|buildroot|openembedded|petalinux"),
        "kernel": ("Ядро и драйверы Linux", r"kernel|device[- ]tree|linux (device )?driver|драйвер\w* (для |під )?linux"),
        "uboot": ("Загрузчики (bootloader, U-Boot)", r"boot\s?loader|u-?boot|завантажувач|secure boot"),
        "ros": ("ROS / ROS 2", r"\bros\s?2?\b"),
        "drivers": ("Разработка драйверов", r"driver|драйвер"),
    },
    "Железо и измерения": {
        "schematics": ("Чтение схем, схемотехника", r"schematic|схемотехн|принципов\w+ схем|читат\w+ схем|електричн\w+ схем|circuit"),
        "pcb": ("Разводка плат (Altium, KiCad)", r"altium|kicad|\bpcb\b|easyeda|eagle|друкован\w+ плат"),
        "scope": ("Осциллограф / логический анализатор", r"oscilloscope|осцилограф|осциллограф|logic(al)? analy[sz]er|логічн\w+ аналізатор"),
        "solder": ("Пайка", r"solder|пайк|паян|паяти|паяль"),
        "datasheet": ("Datasheet и техдокументация", r"data\s?-?sheet|даташит|технічн\w+ документац"),
        "power": ("Питание, батареи, DC-DC", r"dc[-/ ]?dc|power (supply|management|electronics)|\bbms\b|low[- ]power|енергоспожив|джерел\w* живлення|акумулятор|batter(y|ies)"),
        "sensors": ("Датчики, IMU", r"sensor|\bimu\b|датчик|сенсор|гіроскоп|акселеромет"),
        "motors": ("Моторы, ESC, FOC", r"\bmotor|\bbldc\b|\besc\b|\bfoc\b|двигун|сервопривод|\bservo"),
    },
    "Алгоритмы и предметка": {
        "control": ("Управление: PID, автоматика", r"\bpid\b|\bпід\b(?=[- ]?регулятор)|control (theory|algorithm|loop|system)|теорі\w+ (автоматичн|керуван|управлін)|flight control|autopilot|автопілот"),
        "dsp": ("ЦОС, фильтры, Калман", r"\bdsp\b|signal processing|kalman|калман|обробк\w+ сигнал|цифров\w+ обробк"),
        "cv": ("Видео и компьютерное зрение", r"computer vision|opencv|gstreamer|комп.ютерн\w+ з[оі]р|video (stream|process|transm|pipeline)|відео"),
        "ml": ("ML / нейросети на устройстве", r"machine learning|\btinyml|tensorflow|pytorch|neural|нейрон|edge ai|\byolo"),
        "ardupilot": ("ArduPilot / PX4 / Betaflight", r"ardupilot|\bpx4\b|betaflight|\binav\b"),
        "crypto": ("Криптография и безопасность", r"cryptograph|encryption|криптограф|шифруван|secure boot|cyber\s?security|\btls\b"),
        "safety": ("MISRA, ISO 26262, стандарты", r"misra|iso\s?26262|iec\s?6\d{4}|do-178|autosar|functional safety|\baspice\b"),
    },
    "Процесс и инструменты": {
        "git": ("Git", r"\bgit\b|github|gitlab|bitbucket"),
        "cmake": ("CMake / Make", r"\bcmake\b|makefile|\bmake\b(?=[,/ ]+(cmake|gcc|ninja))"),
        "gcc": ("GCC / Clang toolchain", r"\bgcc\b|\bclang\b|toolchain|cross-?compil"),
        "gdb": ("Отладка: GDB, JTAG/SWD, J-Link", r"\bgdb\b|\bjtag\b|\bswd\b|j-?link|openocd|st-?link"),
        "ide": ("STM32Cube / HAL / Keil / IAR", r"cubemx|cubeide|stm32cube|\bhal\b|keil|\biar\b"),
        "cicd": ("CI/CD", r"\bci\s?/?\s?cd\b|jenkins|continuous integration|gitlab ci|github actions"),
        "docker": ("Docker", r"docker"),
        "tests": ("Тесты: unit, HIL", r"unit[- ]?test|\bhil\b|hardware[- ]in[- ]the[- ]loop|юніт|модульн\w+ тест|googletest|gtest|автотест|test automation"),
        "review": ("Code review", r"code review|рев.?ю коду|код[- ]рев|огляд\w* коду"),
        "ota": ("OTA-обновления", r"\bota\b|over[- ]the[- ]air|firmware update|оновлення прошив"),
        "oop": ("Алгоритмы, структуры данных, ООП", r"data structures|структур\w* даних|алгоритм\w* (та|і|й) структур|\bооп\b|\boop\b|design patterns|патерн"),
        "ai": ("AI-инструменты в работе", r"copilot|\bclaude\b|chat\s?gpt|cursor\b|\bllm|ai[- ](tools|assist)"),
    },
}
DOMAINS = {
    "Дроны, БпЛА, оборона": r"дрон|drone|\bбпла\b|\buav|\buas\b|\bfpv\b|mil-?tech|def(ence|ense)|\bзсу\b|оборон|військ|missile|ракет|\bреб\b|безпілот|боєприпас|\bнрк\b|\bugv\b",
    "Автомобили": r"automotive|автомобіл|vehicle(?! detection)|autosar|\becu\b",
    "IoT, умный дом": r"\biot\b|smart home|розумн\w+ (дім|будин)|internet of things",
    "Медицина": r"medical device|med-?tech|healthcare|протез|prosthe|bionic|медичн\w* (прилад|пристр|обладн|техн|вир)",
    "Энергетика": r"energy|енергет|solar|inverter|інвертор|\bev charg|зарядн\w+ станц",
    "Промышленность, автоматика": r"industrial|промислов|\bscada\b|\bplc\b|\bплк\b",
    "Робототехника": r"robot|робот(?!и\b|а\b|у\b|о[юиї]|і\b)",
    "Телеком и сети": r"telecom|телеком|router|base station",
    "Потребительская электроника": r"consumer electronics|wearable|audio device|smart (watch|tv|lock|glasses)",
}
ENGLISH = [("C1+", r"\bc[12]\b|advanced english|fluent|вільн\w+ (володін\w+ )?англ"), ("B2", r"\bb2\b|upper[- ]?intermediate"),
           ("B1", r"\bb1\b|(?<!upper-)(?<!upper )\bintermediate"), ("A2", r"\ba2\b|pre-intermediate|технічн\w+ англ|technical english|читання (технічної )?документац")]
YEARS = r"(\d+)(?:[.,]\d)?\s*(?:\+|[-–—]\s*\d+)?\s*\+?\s*(?:-?[хx]\s*)?(?:years?|рок\w*|рік|год|лет)"
LEVELS = [("Lead / Principal / Architect", r"lead|principal|architect|head|chief|\bcto\b|керівник|staff|начальник"), ("Senior", r"senior|sr\.?\b|старш|провідн"),
          ("Middle", r"middle|\bmid\b"), ("Junior / Trainee", r"junior|trainee|intern\b|стажер|стажист|молодш|без досвіду")]


def hit(rx, t, skill=None):
    # C и CAN ищем с учётом регистра: иначе ловим «can» и отдельную букву «с»
    return bool(re.search(rx, t, 0 if skill in ("c", "can") else re.I))


def main():
    data = json.load(open(HERE / "dou-vacancies.json", encoding="utf-8"))
    vac = data["vacancies"]
    n = len(vac)
    texts = [f'{v["title"]}\n{v["text"]}' for v in vac]
    lvl_of = [next((l for l, rx in LEVELS if re.search(rx, v["title"], re.I)), "Не указан в названии") for v in vac]
    jun = [i for i, l in enumerate(lvl_of) if l.startswith("Junior")]
    groups = []
    for g, skills in SKILLS.items():
        rows = []
        for sid, (name, rx) in skills.items():
            ids = [i for i, t in enumerate(texts) if hit(rx, t, sid)]
            rows.append({"id": sid, "name": name, "count": len(ids), "share": round(len(ids) * 100 / n),
                         "junior": sum(i in jun for i in ids)})
        groups.append({"group": g, "skills": sorted(rows, key=lambda r: -r["count"])})
    eng, years = Counter(), Counter()
    for t in texts:
        eng[next((l for l, rx in ENGLISH if re.search(rx, t, re.I)), "не указан")] += 1
        ys = [int(y) for y in re.findall(YEARS, t, re.I) if 0 < int(y) <= 10]
        years["не указан" if not ys else "10" if min(ys) == 10 else str(min(ys))] += 1
    out = {
        "source": data["source"], "collected": data["collected"][:10], "total": n, "listed": data["listed"], "stopped": data["stopped"],
        "groups": groups, "levels": Counter(lvl_of).most_common(), "english": eng.most_common(),
        "years": sorted(years.items(), key=lambda x: (not x[0].isdigit(), int(x[0]) if x[0].isdigit() else 0)),
        "domains": sorted(((d, sum(hit(rx, t) for t in texts)) for d, rx in DOMAINS.items()), key=lambda x: -x[1]),
        "remote": sum(bool(re.search(r"віддалено|remote", v["cities"] + v["title"], re.I)) for v in vac),
        "reservation": sum(hit(r"бронюван|бронь|reservation from mobil|deferment", t) for t in texts),
        "cities": Counter(c.strip() for v in vac for c in re.split(r",", v["cities"]) if c.strip()).most_common(12),
        "salaries": [{"title": v["title"], "company": v["company"], "salary": v["salary"], "level": l} for v, l in zip(vac, lvl_of) if v["salary"]],
        "vacancies": [{"title": v["title"], "company": v["company"], "cities": v["cities"], "url": v["url"], "level": l, "salary": v["salary"],
                       "skills": [sid for s in SKILLS.values() for sid, (_, rx) in s.items() if hit(rx, t, sid)]} for v, l, t in zip(vac, lvl_of, texts)],
    }
    json.dump(out, open(HERE / "market.json", "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    print(f'{n} из {data["listed"]} вакансий, {data["collected"][:10]} {data["stopped"]}')
    for g in groups:
        print("\n" + g["group"] + ": " + ", ".join(f'{r["name"]} {r["share"]}%' for r in g["skills"]))
    for k in ("levels", "english", "years", "domains", "cities", "remote", "reservation"):
        print(f"\n{k}: {out[k]}")
    print("\nзарплаты:", *(f'{s["salary"]} — {s["title"]}' for s in out["salaries"]), sep="\n")


main()
