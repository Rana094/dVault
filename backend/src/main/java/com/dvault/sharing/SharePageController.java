package com.dvault.sharing;

import org.springframework.stereotype.Controller;
import org.springframework.web.bind.annotation.GetMapping;

@Controller
public class SharePageController {
    @GetMapping("/s") public String recipient() { return "forward:/index.html"; }
}
