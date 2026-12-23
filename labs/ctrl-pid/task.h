#ifndef TASK_H
#define TASK_H

#include <stdbool.h>

typedef struct {
    float kp, ki, kd;
    float out_min, out_max;
    float integral; /* уже умножен на ki, поэтому измеряется в единицах выхода */
    float prev_measurement;
    bool has_prev;
} pid_ctrl_t;

void pid_init(pid_ctrl_t *pid, float kp, float ki, float kd, float out_min, float out_max);

/* Сбросить накопленное состояние, коэффициенты оставить */
void pid_reset(pid_ctrl_t *pid);

/* Один шаг. dt — секунды, больше нуля. Результат всегда внутри [out_min, out_max].
 *   ошибка      e = setpoint - measurement
 *   P = kp * e
 *   I += ki * e * dt
 *   D = -kd * (measurement - prev_measurement) / dt, на первом шаге 0
 * Антивиндап: если выход упёрся в предел, а ошибка толкает его дальше за этот предел,
 * интеграл на этом шаге не увеличивать. */
float pid_update(pid_ctrl_t *pid, float setpoint, float measurement, float dt);

#endif
