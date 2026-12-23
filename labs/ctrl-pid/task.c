#include "task.h"

void pid_init(pid_ctrl_t *pid, float kp, float ki, float kd, float out_min, float out_max)
{
    /* TODO */
}

void pid_reset(pid_ctrl_t *pid)
{
    /* TODO */
}

float pid_update(pid_ctrl_t *pid, float setpoint, float measurement, float dt)
{
    return 0.0f; /* TODO: сначала P, I, D без ограничений, потом антивиндап */
}
